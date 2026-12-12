use anyhow::Result;
use rusqlite::Connection;
#[cfg(test)]
use rusqlite::OptionalExtension;

use crate::db::schema;

/// Schema baseline for a database created by Joto. Bump this and add an
/// explicit migration step when a change is not additive.
const SCHEMA_VERSION: i32 = 1;

/// `STRICT` is part of the definition, so a database created here never needs
/// a rebuild.
fn create_table_ddl(table: &str, columns: &str) -> String {
    format!("CREATE TABLE IF NOT EXISTS {table} (\n        {columns}\n    ) STRICT;")
}

/// Base schema for a fresh database. Every statement uses `IF NOT EXISTS`, so
/// re-running it against an existing database is a no-op.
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
    tx.execute_batch(&indexes_ddl())?;
    let version: i32 = tx.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version == 0 {
        tx.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION};"))?;
    }
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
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
    fn fresh_database_is_version_one() {
        let mut conn = Connection::open_in_memory().unwrap();
        setup_schema(&mut conn).unwrap();

        let version: i32 = conn.query_row("PRAGMA user_version", [], |row| row.get(0)).unwrap();
        assert_eq!(version, SCHEMA_VERSION);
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
}
