use anyhow::Result;
use rusqlite::{Connection, OptionalExtension, Transaction};

use crate::db::schema;

/// `STRICT` is part of the definition, so a database created here never needs
/// the rebuild in `migrate_to_strict`.
fn create_table_ddl(table: &str, columns: &str) -> String {
    format!("CREATE TABLE IF NOT EXISTS {table} (\n        {columns}\n    ) STRICT;")
}

/// Idempotent base schema for a fresh database. Every statement uses
/// `IF NOT EXISTS`, so re-running against an existing database is a no-op;
/// `setup_schema` then converges the tables on `schema.rs`.
fn base_schema_ddl() -> String {
    let tabs = schema::tab_columns_ddl();
    format!(
        "{tabs}
    {closed_tabs}
    {bookmarks}
    {file_history}",
        tabs = create_table_ddl("tabs", &tabs),
        closed_tabs = create_table_ddl("closed_tabs", &tabs),
        bookmarks = create_table_ddl("bookmarks", schema::BOOKMARK_COLUMNS_DDL),
        file_history = create_table_ddl("file_history", schema::FILE_HISTORY_COLUMNS_DDL),
    )
}

/// Indexes and the history prune trigger.
///
/// Declared after the tables converge rather than with them: a legacy database
/// can predate an indexed column, and a `STRICT` rebuild drops every index and
/// trigger attached to the table it replaces.
fn indexes_ddl() -> String {
    format!(
        "CREATE INDEX IF NOT EXISTS idx_tabs_sort_index ON tabs(sort_index);
    CREATE INDEX IF NOT EXISTS idx_closed_tabs_sort_index ON closed_tabs(sort_index);
    CREATE INDEX IF NOT EXISTS idx_bookmarks_created ON bookmarks(created DESC);
    CREATE INDEX IF NOT EXISTS idx_file_history_last_opened ON file_history(last_opened DESC);
    {prune_trigger}",
        prune_trigger = schema::prune_file_history_trigger_ddl(),
    )
}

pub(super) fn setup_schema(conn: &mut Connection) -> Result<()> {
    let tx = conn.transaction()?;
    tx.execute_batch(&base_schema_ddl())?;
    // Existing databases can predate a column addition; `CREATE TABLE IF NOT
    // EXISTS` won't add it, so converge tabs/closed_tabs on TAB_COLUMNS.
    // This also auto-migrates any future nullable or defaulted column added to
    // the single source of truth, with no hand-written migration.
    ensure_tab_columns(&tx, "tabs")?;
    ensure_tab_columns(&tx, "closed_tabs")?;
    migrate_to_strict(&tx)?;
    tx.execute_batch(&indexes_ddl())?;
    tx.commit()?;
    Ok(())
}

/// A column as (name, declared type). The type drives the cast the `STRICT`
/// rebuild applies to every copied value.
type Column = (&'static str, &'static str);

/// Rewrites tables created before `STRICT` was in the DDL. `STRICT` rejects a
/// value of the wrong type instead of storing it, so a boolean cannot land as
/// the text `"true"` and read back as `false`.
///
/// Each table is rebuilt inside its own savepoint: a table that cannot be
/// converted keeps its old definition and the app still opens, rather than
/// failing startup on every launch.
fn migrate_to_strict(tx: &Transaction) -> Result<()> {
    let tab_columns_ddl = schema::tab_columns_ddl();
    let tab_columns: Vec<Column> = schema::TAB_COLUMNS
        .iter()
        .map(|c| (c.name, declared_type(c.ddl)))
        .collect();

    for table in ["tabs", "closed_tabs"] {
        upgrade_to_strict(tx, table, &tab_columns_ddl, &tab_columns)?;
    }
    upgrade_to_strict(tx, "bookmarks", schema::BOOKMARK_COLUMNS_DDL, schema::BOOKMARK_COLUMNS)?;
    upgrade_to_strict(
        tx,
        "file_history",
        schema::FILE_HISTORY_COLUMNS_DDL,
        schema::FILE_HISTORY_COLUMNS,
    )?;
    Ok(())
}

/// Leaves `table` alone when it is already strict, when a newer version owns a
/// column this one does not know, or when the rebuild itself fails.
fn upgrade_to_strict(tx: &Transaction, table: &str, columns_ddl: &str, columns: &[Column]) -> Result<()> {
    if is_strict(tx, table)? {
        return Ok(());
    }
    // A newer version can add a column this one does not know; the rebuild
    // defines the table from the list above and would drop it.
    let known: Vec<&str> = columns.iter().map(|(name, _)| *name).collect();
    let existing = columns_of(tx, table)?;
    if existing.iter().any(|name| !known.contains(&name.as_str())) {
        log::warn!(
            "Leaving {} non-STRICT, it has a column this version does not know",
            table
        );
        return Ok(());
    }
    tx.execute_batch("SAVEPOINT strict_rebuild")?;
    match rebuild_as_strict(tx, table, columns_ddl, columns) {
        Ok(()) => tx.execute_batch("RELEASE strict_rebuild")?,
        Err(e) => {
            log::warn!("Leaving {} non-STRICT, the rebuild failed: {}", table, e);
            tx.execute_batch("ROLLBACK TO strict_rebuild; RELEASE strict_rebuild")?;
        },
    }
    Ok(())
}

/// Column names of `table`, in declaration order.
fn columns_of(conn: &Connection, table: &str) -> rusqlite::Result<Vec<String>> {
    conn.prepare(&format!("PRAGMA table_info({})", table))?
        .query_map([], |row| row.get(1))?
        .collect()
}

/// A missing table counts as strict: `base_schema_ddl` already created it with
/// the flag, so there is nothing to rebuild.
fn is_strict(conn: &Connection, table: &str) -> rusqlite::Result<bool> {
    let strict: Option<i32> = conn
        .query_row(
            "SELECT strict FROM pragma_table_list WHERE schema = 'main' AND name = ?1",
            [table],
            |row| row.get(0),
        )
        .optional()?;
    Ok(strict != Some(0))
}

fn declared_type(ddl: &str) -> &str {
    ddl.split_whitespace().next().unwrap_or("TEXT")
}

fn rebuild_as_strict(tx: &Transaction, table: &str, columns_ddl: &str, columns: &[Column]) -> Result<()> {
    let staging = format!("{table}_rebuild");
    log::info!("Rebuilding {} as STRICT", table);
    tx.execute_batch(&format!("DROP TABLE IF EXISTS {staging};"))?;
    tx.execute_batch(&format!(
        "CREATE TABLE {staging} (\n        {columns_ddl}\n    ) STRICT;"
    ))?;

    // Cast every copied value to its declared type: a row that predates STRICT
    // can hold something STRICT refuses, and the insert would abort the whole
    // migration instead of just slowing it down. A column the table does not
    // have yet keeps its declared default.
    let existing = columns_of(tx, table)?;
    let copied: Vec<Column> = columns
        .iter()
        .copied()
        .filter(|(name, _)| existing.iter().any(|column| column.as_str() == *name))
        .collect();
    let names = copied.iter().map(|(name, _)| *name).collect::<Vec<_>>().join(", ");
    let values = copied
        .iter()
        .map(|(name, ty)| format!("CAST({} AS {})", name, ty))
        .collect::<Vec<_>>()
        .join(", ");
    tx.execute_batch(&format!(
        "INSERT INTO {staging} ({names}) SELECT {values} FROM {table};
         DROP TABLE {table};
         ALTER TABLE {staging} RENAME TO {table};"
    ))?;
    Ok(())
}

fn ensure_tab_columns(tx: &Transaction, table: &str) -> Result<()> {
    let existing = columns_of(tx, table)?;

    for col in schema::TAB_COLUMNS {
        if existing.iter().any(|name| name == col.name) {
            continue;
        }
        if col.ddl.contains("PRIMARY KEY") {
            // A primary key column cannot be retroactively added; every real
            // database already has it from the initial schema.
            continue;
        }
        // SQLite rejects ADD COLUMN for a NOT NULL column without a DEFAULT on a
        // table that has rows; `every_tab_column_can_be_added_to_a_non_empty_table` enforces that.
        log::info!("Adding missing column {} to {}", col.name, table);
        tx.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {} {};", col.name, col.ddl))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn table_columns(conn: &Connection, table: &str) -> Vec<String> {
        conn.prepare(&format!("PRAGMA table_info({})", table))
            .unwrap()
            .query_map([], |row| row.get(1))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap()
    }

    #[test]
    fn fresh_database_ends_with_schema_columns() {
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();

        let expected: Vec<String> = schema::TAB_COLUMNS.iter().map(|c| c.name.to_string()).collect();
        for table in ["tabs", "closed_tabs"] {
            assert_eq!(
                table_columns(&conn, table),
                expected,
                "{} column set drifted from schema",
                table
            );
        }
    }

    #[test]
    fn setup_schema_is_idempotent_on_existing_database() {
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();
        setup_schema(&mut conn).unwrap();

        let expected: Vec<String> = schema::TAB_COLUMNS.iter().map(|c| c.name.to_string()).collect();
        for table in ["tabs", "closed_tabs"] {
            assert_eq!(table_columns(&conn, table), expected);
        }
    }

    #[test]
    fn setup_schema_adds_missing_columns_to_existing_database() {
        // Simulate a database created before `line_ending` existed: the column
        // is missing from the physical tables, and base schema DDL alone won't
        // add it back.
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();
        conn.execute_batch("ALTER TABLE tabs DROP COLUMN line_ending").unwrap();
        conn.execute_batch("ALTER TABLE closed_tabs DROP COLUMN line_ending")
            .unwrap();

        setup_schema(&mut conn).unwrap();

        // ALTER TABLE ADD COLUMN appends columns at the end, so the physical
        // order after a re-add differs from TAB_COLUMNS; compare as sets.
        let mut expected: Vec<String> = schema::TAB_COLUMNS.iter().map(|c| c.name.to_string()).collect();
        for table in ["tabs", "closed_tabs"] {
            let mut actual = table_columns(&conn, table);
            actual.sort();
            expected.sort();
            assert_eq!(actual, expected);
        }
    }

    #[test]
    fn fresh_tables_are_strict() {
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();

        for table in ["tabs", "closed_tabs", "bookmarks", "file_history"] {
            assert!(is_strict(&conn, table).unwrap(), "{} is not STRICT", table);
        }
    }

    #[test]
    fn legacy_tables_are_rebuilt_as_strict_and_keep_their_rows() {
        let mut conn = Connection::open_in_memory().unwrap();
        // Minimal tables as a release before this migration created them: no
        // STRICT flag, and missing every column added since.
        conn.execute_batch(&format!(
            "CREATE TABLE tabs (id TEXT PRIMARY KEY, is_dirty INTEGER NOT NULL DEFAULT 0);
             INSERT INTO tabs (id, is_dirty) VALUES ('a', 1);
             CREATE TABLE file_history (path TEXT PRIMARY KEY, last_opened TEXT NOT NULL);
             INSERT INTO file_history VALUES ('/a.md', '20260101 / 000000');
             {}",
            schema::prune_file_history_trigger_ddl()
        ))
        .unwrap();

        setup_schema(&mut conn).unwrap();

        for table in ["tabs", "closed_tabs", "bookmarks", "file_history"] {
            assert!(is_strict(&conn, table).unwrap(), "{} was left non-STRICT", table);
        }
        let dirty: i32 = conn
            .query_row("SELECT is_dirty FROM tabs WHERE id = 'a'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(dirty, 1, "the rebuild lost the row");
        let path: String = conn
            .query_row("SELECT path FROM file_history", [], |row| row.get(0))
            .unwrap();
        assert_eq!(path, "/a.md", "the rebuild lost the history row");

        // Dropping the old table takes its indexes and triggers with it.
        for (kind, name) in [
            ("trigger", "prune_file_history"),
            ("index", "idx_tabs_sort_index"),
            ("index", "idx_file_history_last_opened"),
        ] {
            let found: i32 = conn
                .query_row(
                    "SELECT COUNT(*) FROM sqlite_schema WHERE type = ?1 AND name = ?2",
                    [kind, name],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(found, 1, "{} {} was dropped by the rebuild", kind, name);
        }
    }

    #[test]
    fn strict_tables_reject_values_of_the_wrong_type() {
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();

        // The value a loose table used to accept for a boolean column.
        assert!(
            conn.execute("INSERT INTO tabs (id, is_dirty) VALUES ('b', 'true')", [])
                .is_err(),
            "STRICT stored a text boolean"
        );
    }

    #[test]
    fn a_table_with_an_unknown_column_is_not_rebuilt() {
        let mut conn = Connection::open_in_memory().unwrap();
        // A downgrade: the database carries a column this version does not define,
        // and the rebuild would drop it.
        conn.execute_batch(
            "CREATE TABLE tabs (id TEXT PRIMARY KEY, future_data TEXT);
             INSERT INTO tabs (id, future_data) VALUES ('a', 'keep me');",
        )
        .unwrap();

        setup_schema(&mut conn).unwrap();

        assert!(
            !is_strict(&conn, "tabs").unwrap(),
            "rebuilt a table with a column it does not know"
        );
        let kept: String = conn
            .query_row("SELECT future_data FROM tabs WHERE id = 'a'", [], |row| row.get(0))
            .unwrap();
        assert_eq!(kept, "keep me");
    }

    #[test]
    fn every_tab_column_can_be_added_to_a_non_empty_table() {
        // Reproduces the upgrade ALTER: SQLite refuses a NOT NULL column without
        // a DEFAULT on a table that already has rows, so such a column in
        // TAB_COLUMNS would break every existing database at startup.
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE tabs (id TEXT PRIMARY KEY); INSERT INTO tabs VALUES ('x');")
            .unwrap();

        for col in schema::TAB_COLUMNS {
            if col.ddl.contains("PRIMARY KEY") {
                continue;
            }
            conn.execute_batch(&format!("ALTER TABLE tabs ADD COLUMN {} {};", col.name, col.ddl))
                .unwrap_or_else(|e| panic!("column `{}` cannot be retrofitted: {e}", col.name));
        }
    }
}
