use crate::utils::{decode_text, looks_binary, run_blocking, validate_path_input};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

/// Hard ceiling on the rows the UI has to render; the panel is a scannable list,
/// not a full-text report.
const MAX_MATCHES: usize = 100;

/// A single file with hundreds of hits is unreadable in a flat list, and the
/// file itself is one click away.
const MAX_MATCHES_PER_FILE: usize = 5;

/// Characters of context kept on each side of the match.
const SNIPPET_CONTEXT_CHARS: usize = 80;

/// Larger files are not notes: reading them would stall the walk for no match
/// worth showing. Mirrors the frontend's per-file read limits in spirit.
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

/// Upper bound on the depth the caller may ask for, so a bad value cannot turn
/// the walk into a whole-filesystem crawl.
const MAX_DEPTH_LIMIT: usize = 64;

/// Stops a pathological tree from freezing the search instead of returning.
const MAX_ENTRIES_SCANNED: usize = 20_000;

/// The walk rules the file tree owns (`src/lib/utils/searchScope.ts`), sent with
/// every query so the tree filter and this scan cannot drift apart.
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchScope {
    pub max_depth: usize,
    pub skip_dirs: Vec<String>,
    pub markdown_extensions: Vec<String>,
    /// Hidden entries are walked only when the file tree shows them.
    pub show_hidden: bool,
}

#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct ContentMatch {
    pub path: String,
    pub line: usize,
    pub text: String,
}

#[derive(Serialize, Debug, Default)]
pub struct ContentSearchResult {
    pub matches: Vec<ContentMatch>,
    /// A limit stopped the walk, so more matches may exist.
    pub truncated: bool,
}

#[tauri::command]
pub async fn search_file_contents(
    root: String,
    query: String,
    markdown_only: bool,
    scope: SearchScope,
) -> Result<ContentSearchResult, String> {
    let (result, duration) = crate::timed!({
        let root_for_task = root.clone();
        let query_for_task = query.clone();
        run_blocking("search file contents", move || {
            search_file_contents_sync(&root_for_task, &query_for_task, markdown_only, &scope)
        })
    });
    let result = result.await?;

    log::debug!(
        "[Storage] search_file_contents | duration={:?} | matches={} | truncated={} | path={}",
        duration,
        result.matches.len(),
        result.truncated,
        root
    );

    Ok(result)
}

/// Scans the files under `root` for a case-insensitive literal match. Reads what
/// is on disk, so unsaved editor buffers are not included.
pub fn search_file_contents_sync(
    root: &str,
    query: &str,
    markdown_only: bool,
    scope: &SearchScope,
) -> Result<ContentSearchResult, String> {
    validate_path_input(root)?;
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err(format!("'{}' is not a directory", root));
    }

    let needle = query.trim();
    let mut result = ContentSearchResult::default();
    if needle.is_empty() {
        return Ok(result);
    }

    // Escaped, so the query is always literal: a search for `a.b` must not
    // match `axb`.
    let pattern = RegexBuilder::new(&regex::escape(needle))
        .case_insensitive(true)
        .build()
        .map_err(|e| format!("Invalid search query: {}", e))?;

    let max_depth = scope.max_depth.clamp(1, MAX_DEPTH_LIMIT);
    let skip_dirs: Vec<&str> = scope.skip_dirs.iter().map(String::as_str).collect();
    let markdown_extensions: HashSet<String> = scope
        .markdown_extensions
        .iter()
        .map(|extension| extension.to_ascii_lowercase())
        .collect();

    let mut visited: HashSet<PathBuf> = HashSet::new();
    if let Ok(canonical) = fs::canonicalize(root_path) {
        visited.insert(canonical);
    }
    let mut stack: Vec<(PathBuf, usize)> = vec![(root_path.to_path_buf(), 0)];
    let mut scanned_entries = 0;

    while let Some((dir, depth)) = stack.pop() {
        if result.matches.len() >= MAX_MATCHES {
            result.truncated = true;
            break;
        }

        // An unreadable subtree is skipped rather than failing the whole search:
        // one permission-denied folder must not hide every other match.
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        let mut paths: Vec<PathBuf> = Vec::new();
        for entry in entries.filter_map(|entry| entry.ok()) {
            if scanned_entries >= MAX_ENTRIES_SCANNED {
                result.truncated = true;
                return Ok(result);
            }
            scanned_entries += 1;
            paths.push(entry.path());
        }
        paths.sort();

        for path in paths {
            if result.matches.len() >= MAX_MATCHES {
                result.truncated = true;
                return Ok(result);
            }
            let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            if !scope.show_hidden && name.starts_with('.') {
                continue;
            }
            // Follows symlinks so a linked note is searchable; a linked folder
            // is still guarded by the canonical-path set below.
            let Ok(metadata) = fs::metadata(&path) else {
                continue;
            };

            if metadata.is_dir() {
                if depth >= max_depth || skip_dirs.contains(&name) {
                    continue;
                }
                let Ok(canonical) = fs::canonicalize(&path) else {
                    continue;
                };
                if visited.insert(canonical) {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            // Sockets and FIFOs would block the read.
            if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
                continue;
            }
            if markdown_only && !is_markdown(name, &markdown_extensions) {
                continue;
            }

            let Ok(bytes) = fs::read(&path) else {
                continue;
            };
            if looks_binary(&bytes) {
                continue;
            }
            let (text, _, _) = decode_text(bytes);
            if scan_text(&path, &text, &pattern, &mut result.matches) {
                result.truncated = true;
            }
        }
    }

    Ok(result)
}

/// Returns true when a per-file or total match cap stopped the scan.
fn scan_text(path: &Path, text: &str, pattern: &Regex, matches: &mut Vec<ContentMatch>) -> bool {
    let path_string = path.to_string_lossy();
    let mut per_file = 0;

    // `split_inclusive` keeps the offsets of `find` aligned with the line, so a
    // match straddling a newline cannot happen and CRLF keeps its terminator.
    for (index, line) in text.split_inclusive('\n').enumerate() {
        let Some(found) = pattern.find(line) else {
            continue;
        };
        matches.push(ContentMatch {
            path: path_string.to_string(),
            line: index + 1,
            text: snippet(line, found.start(), found.end()),
        });
        per_file += 1;
        if per_file >= MAX_MATCHES_PER_FILE || matches.len() >= MAX_MATCHES {
            return true;
        }
    }
    false
}

/// The match with a fixed window of surrounding text, ellipsised on either side
/// when the line is longer. A very long line stays readable, and the window
/// always contains the match.
fn snippet(line: &str, start: usize, end: usize) -> String {
    let line = line.trim_end_matches(['\r', '\n']);
    let end = end.min(line.len());
    let start = start.min(end);

    let chars: Vec<char> = line.chars().collect();
    let start_char = line[..start].chars().count();
    let end_char = start_char + line[start..end].chars().count();
    let from = start_char.saturating_sub(SNIPPET_CONTEXT_CHARS);
    let to = (end_char + SNIPPET_CONTEXT_CHARS).min(chars.len());

    let mut text = String::new();
    if from > 0 {
        text.push('…');
    }
    text.extend(&chars[from..to]);
    if to < chars.len() {
        text.push('…');
    }
    text
}

fn is_markdown(name: &str, extensions: &HashSet<String>) -> bool {
    Path::new(name)
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extensions.contains(&extension.to_ascii_lowercase()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::test_util::make_temp_dir;
    use std::fs;

    fn scope() -> SearchScope {
        SearchScope {
            max_depth: 32,
            skip_dirs: vec!["node_modules".to_string(), "__pycache__".to_string()],
            markdown_extensions: vec!["md".to_string(), "markdown".to_string()],
            show_hidden: false,
        }
    }

    fn search(root: &Path, query: &str) -> ContentSearchResult {
        search_file_contents_sync(&root.to_string_lossy(), query, false, &scope()).unwrap()
    }

    #[test]
    fn finds_matches_case_insensitively_with_their_line_numbers() {
        let dir = make_temp_dir("search-lines");
        fs::write(dir.join("note.md"), "# Title\n\nThe QUICK brown fox\nis quick again\n").unwrap();

        let result = search(&dir, "quick");

        assert_eq!(result.matches.len(), 2);
        assert_eq!(result.matches[0].line, 3);
        assert!(result.matches[0].text.contains("QUICK"));
        assert_eq!(result.matches[1].line, 4);
        assert!(!result.truncated);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn treats_the_query_as_literal_text() {
        let dir = make_temp_dir("search-literal");
        fs::write(dir.join("note.md"), "a.b axb\n").unwrap();

        let result = search(&dir, "a.b");

        assert_eq!(result.matches.len(), 1, "the dot matched any character");
        assert_eq!(result.matches[0].line, 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn skips_hidden_and_skip_listed_directories() {
        let dir = make_temp_dir("search-skip");
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::create_dir_all(dir.join("notes")).unwrap();
        fs::write(dir.join("node_modules/pkg/a.md"), "needle").unwrap();
        fs::write(dir.join(".git/b.md"), "needle").unwrap();
        fs::write(dir.join(".hidden.md"), "needle").unwrap();
        fs::write(dir.join("notes/ok.md"), "needle").unwrap();

        let result = search(&dir, "needle");

        assert_eq!(result.matches.len(), 1, "{:?}", result.matches);
        assert!(result.matches[0].path.ends_with("notes/ok.md"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn hidden_entries_are_searched_when_the_tree_shows_them() {
        let dir = make_temp_dir("search-show-hidden");
        fs::write(dir.join(".hidden.md"), "needle").unwrap();
        let mut scope = scope();
        scope.show_hidden = true;

        let result = search_file_contents_sync(&dir.to_string_lossy(), "needle", false, &scope).unwrap();

        assert_eq!(result.matches.len(), 1, "{:?}", result.matches);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn caps_matches_per_file() {
        let dir = make_temp_dir("search-per-file-cap");
        let many: String = (0..10).map(|_| "needle\n").collect();
        fs::write(dir.join("many.md"), many).unwrap();

        let result = search(&dir, "needle");

        assert_eq!(result.matches.len(), MAX_MATCHES_PER_FILE);
        assert!(result.truncated, "hitting the per-file cap must be reported");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn caps_matches_overall() {
        let dir = make_temp_dir("search-overall-cap");
        for index in 0..MAX_MATCHES {
            fs::write(dir.join(format!("f{index:03}.md")), "needle\nneedle\n").unwrap();
        }

        let result = search(&dir, "needle");

        assert_eq!(result.matches.len(), MAX_MATCHES);
        assert!(result.truncated, "hitting the cap must be reported");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn skips_binary_and_oversized_files() {
        let dir = make_temp_dir("search-binary");
        fs::write(dir.join("binary.md"), b"needle\0needle").unwrap();
        let oversized = format!("needle\n{}", "x".repeat(MAX_FILE_BYTES as usize));
        fs::write(dir.join("big.md"), oversized).unwrap();
        fs::write(dir.join("small.md"), "needle\n").unwrap();

        let result = search(&dir, "needle");

        assert_eq!(result.matches.len(), 1);
        assert!(result.matches[0].path.ends_with("small.md"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn markdown_only_skips_other_extensions() {
        let dir = make_temp_dir("search-markdown-only");
        fs::write(dir.join("note.md"), "needle\n").unwrap();
        fs::write(dir.join("note.txt"), "needle\n").unwrap();

        let result = search_file_contents_sync(&dir.to_string_lossy(), "needle", true, &scope()).unwrap();

        assert_eq!(result.matches.len(), 1);
        assert!(result.matches[0].path.ends_with("note.md"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn windows_long_lines_around_the_match() {
        let dir = make_temp_dir("search-snippet");
        let line = format!("{}needle{}", "a".repeat(500), "b".repeat(500));
        fs::write(dir.join("long.md"), format!("{}\n", line)).unwrap();

        let result = search(&dir, "needle");

        let text = &result.matches[0].text;
        assert!(text.starts_with('…') && text.ends_with('…'), "{}", text);
        assert!(text.contains("needle"));
        assert_eq!(
            text.chars().count(),
            SNIPPET_CONTEXT_CHARS * 2 + "needle".chars().count() + 2
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_a_root_that_is_not_a_directory() {
        let dir = make_temp_dir("search-root");
        let missing = dir.join("missing");
        assert!(search_file_contents_sync(&missing.to_string_lossy(), "needle", false, &scope()).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_empty_query_matches_nothing() {
        let dir = make_temp_dir("search-empty");
        fs::write(dir.join("note.md"), "needle\n").unwrap();

        let result = search(&dir, "   ");

        assert!(result.matches.is_empty());
        assert!(!result.truncated);
        fs::remove_dir_all(&dir).unwrap();
    }
}
