use crate::markdown::config::MarkdownFlavor;
use crate::utils::{atomic_write, handle_io_error, run_blocking, validate_path_input};
use comrak::nodes::{NodeValue, Sourcepos};
use comrak::{Arena, parse_document};
use mdzip_core::{Application, CreateOptions, MdzArchive, MdzError, Mode};
use serde::Serialize;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};

const ENTRY_NAME: &str = "index.md";
const ASSET_DIR: &str = "images";
const FALLBACK_ASSET_NAME: &str = "image";
const RESERVED_PATH_CHARS: &[char] = &['\\', ':', '*', '?', '"', '<', '>', '|', '/'];
const IMAGE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "tif", "tiff", "avif",
];
const HEX_DIGITS: &[u8; 16] = b"0123456789ABCDEF";

#[derive(Debug, Serialize)]
pub struct ExportMdzResult {
    pub assets: usize,
    pub skipped: Vec<String>,
    pub outside: Vec<String>,
}

#[derive(Debug, Serialize)]
pub struct ImportMdzResult {
    pub entry_path: String,
    pub files: usize,
}

type BuildMdzipResult = (Vec<u8>, usize, Vec<String>, Vec<String>);

fn map_mdz_error(error: MdzError) -> String {
    format!("{}: {}", error.code(), error.message())
}

struct Replacement {
    start: usize,
    end: usize,
    value: String,
}

struct AssetCollector {
    directory: Option<PathBuf>,
    canonical_directory: Option<PathBuf>,
    assets: Vec<(String, Vec<u8>)>,
    by_source: HashMap<PathBuf, String>,
    used_names: HashSet<String>,
    skipped: Vec<String>,
    skipped_seen: HashSet<String>,
    outside: Vec<String>,
    outside_seen: HashSet<String>,
}

impl AssetCollector {
    fn new(directory: Option<PathBuf>) -> Self {
        let canonical_directory = directory.as_deref().and_then(|dir| dunce::canonicalize(dir).ok());
        Self {
            directory,
            canonical_directory,
            assets: Vec::new(),
            by_source: HashMap::new(),
            used_names: HashSet::new(),
            skipped: Vec::new(),
            skipped_seen: HashSet::new(),
            outside: Vec::new(),
            outside_seen: HashSet::new(),
        }
    }

    fn record_skip(&mut self, raw_url: &str) {
        if self.skipped_seen.insert(raw_url.to_string()) {
            self.skipped.push(raw_url.to_string());
        }
    }

    fn record_outside(&mut self, canonical: &Path) {
        let path = canonical.to_string_lossy().into_owned();
        if self.outside_seen.insert(path.clone()) {
            self.outside.push(path);
        }
    }

    fn archive_asset_for(&mut self, raw_url: &str) -> Option<String> {
        let raw = raw_url.trim();
        let local_url: Cow<'_, str> = match file_url_to_path(raw) {
            Some(path) => Cow::Owned(path),
            None => {
                if is_external_url(raw) {
                    return None;
                }
                Cow::Borrowed(raw)
            },
        };

        // Strip the URL suffix before decoding: an escaped `%23` is part of a filename, not a fragment.
        let path_part = local_url.split(['#', '?']).next().unwrap_or(local_url.as_ref());
        let decoded = percent_decode_url(path_part).replace('\\', "/");
        if decoded.is_empty() {
            return None;
        }

        let candidate = PathBuf::from(&decoded);
        let resolved = if candidate.is_absolute() {
            candidate
        } else if let Some(directory) = &self.directory {
            directory.join(candidate)
        } else {
            self.record_skip(raw_url);
            return None;
        };

        let canonical = match dunce::canonicalize(&resolved) {
            Ok(path) if path.is_file() => path,
            _ => {
                self.record_skip(raw_url);
                return None;
            },
        };

        if !is_image_asset_path(&canonical) {
            self.record_skip(raw_url);
            return None;
        }

        let outside = self
            .canonical_directory
            .as_deref()
            .is_none_or(|directory| !canonical.starts_with(directory));

        if let Some(existing) = self.by_source.get(&canonical).cloned() {
            if outside {
                self.record_outside(&canonical);
            }
            return Some(existing);
        }

        let bytes = match std::fs::read(&canonical) {
            Ok(bytes) => bytes,
            Err(_) => {
                self.record_skip(raw_url);
                return None;
            },
        };
        if outside {
            self.record_outside(&canonical);
        }

        let original_name = canonical
            .file_name()
            .and_then(|name| name.to_str())
            .map(sanitize_asset_name)
            .unwrap_or_else(|| FALLBACK_ASSET_NAME.to_string());
        let archive_path = format!("{}/{}", ASSET_DIR, self.unique_asset_name(&original_name));
        self.by_source.insert(canonical, archive_path.clone());
        self.assets.push((archive_path.clone(), bytes));
        Some(archive_path)
    }

    fn unique_asset_name(&mut self, base_name: &str) -> String {
        let (stem, extension) = match base_name.rfind('.') {
            Some(index) if index > 0 => (&base_name[..index], &base_name[index..]),
            _ => (base_name, ""),
        };
        let mut candidate = base_name.to_string();
        let mut suffix = 2usize;
        while self.used_names.contains(&candidate.to_lowercase()) {
            candidate = format!("{}-{}{}", stem, suffix, extension);
            suffix += 1;
        }
        self.used_names.insert(candidate.to_lowercase());
        candidate
    }
}

fn is_image_asset_path(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            IMAGE_EXTENSIONS
                .iter()
                .any(|allowed| extension.eq_ignore_ascii_case(allowed))
        })
}

fn file_url_to_path(url: &str) -> Option<String> {
    let scheme = url.get(..5)?;
    if !scheme.eq_ignore_ascii_case("file:") {
        return None;
    }
    let rest = &url[5..];
    let Some(after) = rest.strip_prefix("//") else {
        return Some(rest.to_string());
    };
    let (authority, path) = after.split_once('/').unwrap_or((after, ""));
    if authority.is_empty() || authority.eq_ignore_ascii_case("localhost") {
        let bytes = path.as_bytes();
        if bytes.first().is_some_and(|byte| byte.is_ascii_alphabetic()) && bytes.get(1) == Some(&b':') {
            Some(path.to_string())
        } else {
            Some(format!("/{}", path))
        }
    } else {
        Some(format!("//{}/{}", authority, path))
    }
}

fn is_external_url(url: &str) -> bool {
    if url.is_empty() || url.starts_with("//") || url.starts_with('#') {
        return true;
    }
    let bytes = url.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        // A drive letter, not a URL scheme.
        return false;
    }
    if let Some(colon) = url.find(':') {
        let scheme = &url[..colon];
        if !scheme.is_empty()
            && scheme.as_bytes()[0].is_ascii_alphabetic()
            && scheme
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'-' | b'.'))
        {
            return true;
        }
    }
    false
}

fn percent_decode_url(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%'
            && index + 2 < bytes.len()
            && bytes[index + 1].is_ascii_hexdigit()
            && bytes[index + 2].is_ascii_hexdigit()
        {
            let high = hex_value(bytes[index + 1]);
            let low = hex_value(bytes[index + 2]);
            out.push((high << 4) | low);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_value(byte: u8) -> u8 {
    match byte {
        b'0'..=b'9' => byte - b'0',
        b'a'..=b'f' => byte - b'a' + 10,
        _ => byte - b'A' + 10,
    }
}

fn encode_markdown_url(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~' | b'/') {
            out.push(byte as char);
        } else {
            out.push('%');
            out.push(HEX_DIGITS[(byte >> 4) as usize] as char);
            out.push(HEX_DIGITS[(byte & 0x0F) as usize] as char);
        }
    }
    out
}

fn html_image_source_spans(html: &str) -> Vec<(usize, usize)> {
    let bytes = html.as_bytes();
    let mut spans = Vec::new();
    let mut index = 0usize;
    while index < bytes.len() {
        if bytes[index] != b'<' {
            index += 1;
            continue;
        }
        let mut cursor = index + 1;
        if bytes.get(cursor) == Some(&b'/') {
            index += 1;
            continue;
        }
        let name_start = cursor;
        while cursor < bytes.len() && (bytes[cursor].is_ascii_alphanumeric() || matches!(bytes[cursor], b'-' | b':')) {
            cursor += 1;
        }
        if !html[name_start..cursor].eq_ignore_ascii_case("img") {
            index += 1;
            continue;
        }

        while cursor < bytes.len() {
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor >= bytes.len() {
                break;
            }
            if bytes[cursor] == b'>' {
                cursor += 1;
                break;
            }
            if bytes[cursor] == b'/' && bytes.get(cursor + 1) == Some(&b'>') {
                cursor += 2;
                break;
            }
            let attr_start = cursor;
            while cursor < bytes.len()
                && !bytes[cursor].is_ascii_whitespace()
                && !matches!(bytes[cursor], b'=' | b'>' | b'/')
            {
                cursor += 1;
            }
            let attr_name = &html[attr_start..cursor];
            while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                cursor += 1;
            }
            if cursor < bytes.len() && bytes[cursor] == b'=' {
                cursor += 1;
                while cursor < bytes.len() && bytes[cursor].is_ascii_whitespace() {
                    cursor += 1;
                }
                let (value_start, value_end) = if cursor < bytes.len() && matches!(bytes[cursor], b'"' | b'\'') {
                    let quote = bytes[cursor];
                    cursor += 1;
                    let start = cursor;
                    while cursor < bytes.len() && bytes[cursor] != quote {
                        cursor += 1;
                    }
                    let end = cursor;
                    if cursor < bytes.len() {
                        cursor += 1;
                    }
                    (start, end)
                } else {
                    let start = cursor;
                    while cursor < bytes.len() && !bytes[cursor].is_ascii_whitespace() && bytes[cursor] != b'>' {
                        cursor += 1;
                    }
                    (start, cursor)
                };
                if attr_name.eq_ignore_ascii_case("src") && value_end > value_start {
                    spans.push((value_start, value_end));
                }
            } else if cursor == attr_start {
                cursor += 1;
            }
        }
        index = cursor.max(index + 1);
    }
    spans
}

fn sanitize_asset_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|character| {
            if character.is_control() || RESERVED_PATH_CHARS.contains(&character) {
                '_'
            } else {
                character
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        FALLBACK_ASSET_NAME.to_string()
    } else {
        trimmed.to_string()
    }
}

fn line_starts(content: &str) -> Vec<usize> {
    let mut starts = vec![0];
    for (index, byte) in content.bytes().enumerate() {
        if byte == b'\n' {
            starts.push(index + 1);
        }
    }
    starts
}

fn line_col_to_offset(starts: &[usize], line: usize, column: usize, len: usize) -> Option<usize> {
    let start = *starts.get(line.checked_sub(1)?)?;
    let offset = start.checked_add(column.checked_sub(1)?)?;
    (offset <= len).then_some(offset)
}

fn source_span(content: &str, starts: &[usize], sourcepos: Sourcepos) -> Option<(usize, usize)> {
    let start = line_col_to_offset(starts, sourcepos.start.line, sourcepos.start.column, content.len())?;
    let end_inclusive = line_col_to_offset(starts, sourcepos.end.line, sourcepos.end.column, content.len())?;
    let end = end_inclusive.saturating_add(1).min(content.len());
    if start >= end || !content.is_char_boundary(start) || !content.is_char_boundary(end) {
        return None;
    }
    Some((start, end))
}

/// Returns the byte span of the link destination after `start` in `tail`.
fn parse_destination(tail: &str) -> Option<(usize, usize)> {
    let bytes = tail.as_bytes();
    let mut start = 0;
    while start < bytes.len() && bytes[start].is_ascii_whitespace() {
        start += 1;
    }
    if start >= bytes.len() {
        return None;
    }

    if bytes[start] == b'<' {
        let mut index = start + 1;
        while index < bytes.len() {
            match bytes[index] {
                b'\\' if index + 1 < bytes.len() => index += 2,
                b'>' => return Some((start, index + 1)),
                _ => index += 1,
            }
        }
        return None;
    }

    let mut index = start;
    let mut parentheses = 0usize;
    while index < bytes.len() {
        match bytes[index] {
            b'\\' if index + 1 < bytes.len() => index += 2,
            b'(' => {
                parentheses += 1;
                index += 1;
            },
            b')' => {
                if parentheses == 0 {
                    break;
                }
                parentheses -= 1;
                index += 1;
            },
            byte if byte.is_ascii_whitespace() => break,
            _ => index += 1,
        }
    }
    (index > start).then_some((start, index))
}

fn inline_destination_span(content: &str, span: (usize, usize)) -> Option<(usize, usize)> {
    let slice = &content[span.0..span.1];
    let bytes = slice.as_bytes();
    let mut index = usize::from(bytes.first() == Some(&b'!'));
    if bytes.get(index) != Some(&b'[') {
        return None;
    }
    index += 1;
    let mut bracket_depth = 1usize;
    while index < bytes.len() && bracket_depth > 0 {
        match bytes[index] {
            b'\\' if index + 1 < bytes.len() => index += 2,
            b'[' => {
                bracket_depth += 1;
                index += 1;
            },
            b']' => {
                bracket_depth -= 1;
                index += 1;
            },
            _ => index += 1,
        }
    }
    if bracket_depth != 0 || bytes.get(index) != Some(&b'(') {
        return None;
    }
    let separator = index + 1;
    let (relative_start, relative_end) = parse_destination(&slice[separator..])?;
    Some((span.0 + separator + relative_start, span.0 + separator + relative_end))
}

fn reference_destination_span(content: &str, span: (usize, usize)) -> Option<(usize, usize)> {
    let slice = &content[span.0..span.1];
    let separator = slice.find("]:")? + 2;
    let (relative_start, relative_end) = parse_destination(&slice[separator..])?;
    Some((span.0 + separator + relative_start, span.0 + separator + relative_end))
}

fn apply_replacements(content: &str, mut replacements: Vec<Replacement>) -> Result<String, String> {
    replacements.sort_by_key(|replacement| replacement.start);
    let mut output = String::with_capacity(content.len());
    let mut cursor = 0;
    for replacement in replacements {
        if replacement.start < cursor
            || replacement.end > content.len()
            || replacement.start >= replacement.end
            || !content.is_char_boundary(replacement.start)
            || !content.is_char_boundary(replacement.end)
        {
            return Err("Could not rewrite image links in the document".to_string());
        }
        output.push_str(&content[cursor..replacement.start]);
        output.push_str(&replacement.value);
        cursor = replacement.end;
    }
    output.push_str(&content[cursor..]);
    Ok(output)
}

fn build_mdzip(
    content: &str,
    title: &str,
    source_path: Option<&Path>,
    flavor: Option<String>,
) -> Result<BuildMdzipResult, String> {
    let directory = source_path.and_then(Path::parent).map(Path::to_path_buf);
    let mut collector = AssetCollector::new(directory);
    let mut reference_labels: HashSet<String> = HashSet::new();

    let mut options = MarkdownFlavor::from_option_str(flavor).to_comrak_options();
    options.parse.leave_link_reference_definitions = true;
    let arena = Arena::new();
    let root = parse_document(&arena, content, &options);

    for node in root.descendants() {
        if let NodeValue::Image(link) = &node.data.borrow().value
            && let Some(reference) = &link.reference
        {
            reference_labels.insert(reference.clone());
        }
    }

    let starts = line_starts(content);
    let mut replacements = Vec::new();
    for node in root.descendants() {
        let data = node.data.borrow();
        let span = source_span(content, &starts, data.sourcepos);
        match &data.value {
            NodeValue::Image(link) if link.reference.is_none() => {
                let Some(asset_path) = collector.archive_asset_for(&link.url) else {
                    continue;
                };
                let Some((start, end)) = span.and_then(|span| inline_destination_span(content, span)) else {
                    continue;
                };
                replacements.push(Replacement {
                    start,
                    end,
                    value: encode_markdown_url(&asset_path),
                });
            },
            NodeValue::LinkReferenceDefinition(definition)
                if reference_labels.contains(&definition.normalized_label) =>
            {
                let Some(asset_path) = collector.archive_asset_for(&definition.url) else {
                    continue;
                };
                let Some((start, end)) = span.and_then(|span| reference_destination_span(content, span)) else {
                    continue;
                };
                replacements.push(Replacement {
                    start,
                    end,
                    value: encode_markdown_url(&asset_path),
                });
            },
            NodeValue::HtmlInline(_) | NodeValue::HtmlBlock(_) => {
                let Some((span_start, span_end)) = span else {
                    continue;
                };
                let slice = &content[span_start..span_end];
                for (src_start, src_end) in html_image_source_spans(slice) {
                    let Some(asset_path) = collector.archive_asset_for(&slice[src_start..src_end]) else {
                        continue;
                    };
                    replacements.push(Replacement {
                        start: span_start + src_start,
                        end: span_start + src_end,
                        value: encode_markdown_url(&asset_path),
                    });
                }
            },
            _ => {},
        }
    }
    let rewritten = apply_replacements(content, replacements)?;
    let assets_count = collector.assets.len();
    let mut entries = Vec::with_capacity(assets_count + 1);
    entries.push((ENTRY_NAME.to_string(), rewritten.into_bytes()));
    entries.extend(collector.assets);

    let mut create_options = CreateOptions::new()
        .entry_point(ENTRY_NAME)
        .mode(Mode::Document)
        .application(Application::new("Joto", env!("CARGO_PKG_VERSION")));
    let trimmed_title = title.trim();
    if !trimmed_title.is_empty() {
        create_options = create_options.title(trimmed_title);
    }

    let bytes = mdzip_core::create(entries, &create_options).map_err(map_mdz_error)?;
    Ok((bytes, assets_count, collector.skipped, collector.outside))
}

fn is_windows_reserved_segment(segment: &str) -> bool {
    let base = segment.split('.').next().unwrap_or(segment);
    let upper = base.trim_end_matches([' ', '.']).to_ascii_uppercase();
    matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$") || {
        let bytes = upper.as_bytes();
        bytes.len() == 4
            && (bytes.starts_with(b"COM") || bytes.starts_with(b"LPT"))
            && (b'1'..=b'9').contains(&bytes[3])
    }
}

fn safe_extract_path(root: &Path, entry: &str) -> Result<PathBuf, String> {
    let trimmed = entry.trim_end_matches('/');
    if trimmed.is_empty() || trimmed.starts_with('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err(format!("Unsafe archive path: {}", entry));
    }
    let mut target = root.to_path_buf();
    for segment in trimmed.split('/') {
        // Windows strips trailing spaces and dots per component. Rejecting
        // shapes that collapse to "." or ".." also keeps those names out on
        // every platform.
        let portable = segment.trim_end_matches([' ', '.']);
        if segment.is_empty()
            || segment == "."
            || segment == ".."
            || portable.is_empty()
            || portable == "."
            || portable == ".."
        {
            return Err(format!("Unsafe archive path: {}", entry));
        }
        if segment
            .chars()
            .any(|character| character.is_control() || RESERVED_PATH_CHARS.contains(&character))
        {
            return Err(format!("Unsafe archive path: {}", entry));
        }
        if cfg!(windows) && (portable.len() != segment.len() || is_windows_reserved_segment(segment)) {
            return Err(format!("Archive path is not supported on Windows: {}", entry));
        }
        target.push(segment);
    }
    Ok(target)
}

fn clear_destination(destination: &Path) -> std::io::Result<()> {
    for entry in std::fs::read_dir(destination)? {
        let entry = entry?;
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            std::fs::remove_dir_all(&path)?;
        } else {
            std::fs::remove_file(&path)?;
        }
    }
    Ok(())
}

fn extract_archive(archive: &MdzArchive, entry: &str, destination: &Path) -> Result<ImportMdzResult, String> {
    let entry_path = safe_extract_path(destination, entry)?;
    let mut directories = Vec::new();
    for directory in archive.directories() {
        directories.push(safe_extract_path(destination, directory)?);
    }
    let mut files = Vec::with_capacity(archive.files().len());
    for file in archive.files() {
        files.push((file.to_string(), safe_extract_path(destination, file)?));
    }

    for directory in &directories {
        std::fs::create_dir_all(directory)
            .map_err(|e| handle_io_error(Some(&directory.to_string_lossy()), "create folder", e))?;
    }
    let mut extracted = 0usize;
    for (file, target) in &files {
        let bytes = archive.read_bytes(file).map_err(map_mdz_error)?;
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| handle_io_error(Some(&parent.to_string_lossy()), "create folder", e))?;
        }
        let mut output = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)
            .map_err(|e| handle_io_error(Some(&target.to_string_lossy()), "extract file", e))?;
        output
            .write_all(&bytes)
            .map_err(|e| handle_io_error(Some(&target.to_string_lossy()), "write extracted file", e))?;
        extracted += 1;
    }

    for link in archive.special_files() {
        log::warn!("Skipping symbolic link entry in MDZip archive: {}", link);
    }

    Ok(ImportMdzResult {
        entry_path: entry_path.to_string_lossy().into_owned(),
        files: extracted,
    })
}

fn import_mdzip_sync(archive_path: &str, destination: &str) -> Result<ImportMdzResult, String> {
    let archive = MdzArchive::open_path(archive_path).map_err(map_mdz_error)?;
    let entry = archive.entry_point().map_err(map_mdz_error)?;

    let destination_path = Path::new(destination);
    let mut created_destination = false;
    match std::fs::symlink_metadata(destination_path) {
        Ok(meta) if meta.file_type().is_symlink() || !meta.is_dir() => {
            return Err("Destination must be a folder".to_string());
        },
        Ok(_) => {
            let mut entries = std::fs::read_dir(destination_path)
                .map_err(|e| handle_io_error(Some(destination), "read destination folder", e))?;
            if entries.next().is_some() {
                return Err("Destination folder is not empty".to_string());
            }
        },
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            std::fs::create_dir_all(destination_path)
                .map_err(|e| handle_io_error(Some(destination), "create destination folder", e))?;
            created_destination = true;
        },
        Err(error) => return Err(handle_io_error(Some(destination), "inspect destination folder", error)),
    }

    let result = extract_archive(&archive, &entry, destination_path);
    if result.is_err() {
        let cleanup = if created_destination {
            std::fs::remove_dir_all(destination_path)
        } else {
            clear_destination(destination_path)
        };
        if let Err(error) = cleanup {
            log::warn!(
                "Failed to clean up partial MDZip extraction in '{}': {}",
                destination,
                error
            );
        }
    }
    result
}

#[tauri::command]
pub async fn export_to_mdz(
    path: String,
    content: String,
    title: String,
    source_path: Option<String>,
    flavor: Option<String>,
) -> Result<ExportMdzResult, String> {
    validate_path_input(&path)?;
    if let Some(source) = source_path.as_deref() {
        validate_path_input(source)?;
    }

    let (built, duration) = crate::timed!({
        run_blocking("export_to_mdz", move || {
            let source = source_path
                .as_deref()
                .filter(|source| !source.is_empty())
                .map(Path::new);
            build_mdzip(&content, &title, source, flavor)
        })
        .await
    });
    let (bytes, assets, skipped, outside) = built?;

    let path_buf = PathBuf::from(&path);
    atomic_write(&path_buf, &bytes)
        .await
        .map_err(|e| handle_io_error(Some(&path), "write MDZip file", e))?;

    log::info!(
        "[Export] export_to_mdz | duration={:?} | size={} bytes | assets={} | skipped={} | outside={} | path={}",
        duration,
        bytes.len(),
        assets,
        skipped.len(),
        outside.len(),
        path
    );

    Ok(ExportMdzResult {
        assets,
        skipped,
        outside,
    })
}

#[tauri::command]
pub async fn import_mdz(path: String, destination: String) -> Result<ImportMdzResult, String> {
    validate_path_input(&path)?;
    validate_path_input(&destination)?;

    let log_path = path.clone();
    let (result, duration) =
        crate::timed!({ run_blocking("import_mdz", move || import_mdzip_sync(&path, &destination)).await });
    let result = result?;

    log::info!(
        "[Import] import_mdz | duration={:?} | files={} | path={}",
        duration,
        result.files,
        log_path
    );

    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::test_util::make_temp_dir;

    fn write_file(path: &Path, bytes: &[u8]) {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, bytes).unwrap();
    }

    fn write_raw_zip(path: &Path, entries: &[(&str, &[u8])]) {
        let file = std::fs::File::create(path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default();
        for (name, bytes) in entries {
            zip.start_file(*name, options).unwrap();
            zip.write_all(bytes).unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn exports_markdown_with_referenced_image_and_manifest() {
        let dir = make_temp_dir("mdz-export");
        let doc = dir.join("note.md");
        write_file(&dir.join("pics/logo.png"), b"PNG");

        let (bytes, assets, skipped, outside) = build_mdzip(
            "# Guide\n\n![Logo](pics/logo.png)\n",
            "My Guide",
            Some(&doc),
            Some("gfm".to_string()),
        )
        .unwrap();

        assert_eq!(assets, 1);
        assert!(skipped.is_empty());
        assert!(outside.is_empty());
        let archive = MdzArchive::open(bytes).unwrap();
        assert_eq!(archive.entry_point().unwrap(), "index.md");
        assert_eq!(archive.title(), Some("My Guide"));
        assert_eq!(archive.read_bytes("images/logo.png").unwrap(), b"PNG");
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("![Logo](images/logo.png)"), "{text}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rewrites_parent_and_percent_encoded_image_paths() {
        let dir = make_temp_dir("mdz-encoded");
        let doc = dir.join("docs/note.md");
        std::fs::create_dir_all(dir.join("docs")).unwrap();
        write_file(&dir.join("assets/My Photo.png"), b"PHOTO");

        let content = "![a](../assets/My%20Photo.png \"T\")\n\n![b](<../assets/My Photo.png>)\n";
        let (bytes, assets, skipped, outside) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 1);
        assert!(skipped.is_empty());
        assert_eq!(outside.len(), 1, "{outside:?}");
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("![a](images/My%20Photo.png \"T\")"), "{text}");
        assert!(text.contains("![b](images/My%20Photo.png)"), "{text}");
        assert_eq!(archive.read_bytes("images/My Photo.png").unwrap(), b"PHOTO");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rewrites_reference_style_image_definitions() {
        let dir = make_temp_dir("mdz-refdef");
        let doc = dir.join("note.md");
        write_file(&dir.join("pics/logo.png"), b"PNG");

        let content = "![Logo][logo]\n\n[logo]: pics/logo.png\n";
        let (bytes, assets, _, _) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 1);
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("![Logo][logo]"), "{text}");
        assert!(text.contains("[logo]: images/logo.png"), "{text}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn deduplicates_named_images_and_reuses_one_asset_for_repeated_links() {
        let dir = make_temp_dir("mdz-dedupe");
        let doc = dir.join("note.md");
        write_file(&dir.join("a/logo.png"), b"A");
        write_file(&dir.join("b/logo.png"), b"B");

        let content = "![1](a/logo.png)\n![2](a/logo.png)\n![3](b/logo.png)\n";
        let (bytes, assets, _, _) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 2);
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert_eq!(text.matches("images/logo.png").count(), 2, "{text}");
        assert!(text.contains("![3](images/logo-2.png)"), "{text}");
        assert_eq!(archive.read_bytes("images/logo.png").unwrap(), b"A");
        assert_eq!(archive.read_bytes("images/logo-2.png").unwrap(), b"B");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn skips_missing_local_images_and_keeps_remote_links() {
        let dir = make_temp_dir("mdz-skip");
        let doc = dir.join("note.md");

        let content = "![x](missing.png)\n\n![y](https://example.com/a.png)\n";
        let (bytes, assets, skipped, _) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 0);
        assert_eq!(skipped, vec!["missing.png".to_string()]);
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("![y](https://example.com/a.png)"), "{text}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rewrites_image_links_on_crlf_lines() {
        let dir = make_temp_dir("mdz-crlf");
        let doc = dir.join("note.md");
        write_file(&dir.join("p.png"), b"P");

        let content = "Intro\r\n\r\n![x](p.png)\r\n";
        let (bytes, assets, _, _) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 1);
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("![x](images/p.png)"), "{text}");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rewrites_raw_html_image_sources() {
        let dir = make_temp_dir("mdz-html-image");
        let doc = dir.join("note.md");
        write_file(&dir.join("pics/logo.png"), b"PNG");

        let content = "<p><img alt=\"Logo\" src=\"pics/logo.png\"></p>\n\n<img src='pics/logo.png'>\n";
        let (bytes, assets, skipped, _) = build_mdzip(content, "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 1);
        assert!(skipped.is_empty());
        let archive = MdzArchive::open(bytes).unwrap();
        let text = archive.read_text("index.md").unwrap();
        assert!(text.contains("src=\"images/logo.png\""), "{text}");
        assert!(text.contains("src='images/logo.png'"), "{text}");
        assert_eq!(archive.read_bytes("images/logo.png").unwrap(), b"PNG");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn skips_local_files_that_are_not_images() {
        let dir = make_temp_dir("mdz-non-image");
        let doc = dir.join("note.md");
        write_file(&dir.join("secret.txt"), b"secret");

        let (bytes, assets, skipped, _) = build_mdzip("![x](secret.txt)\n", "Doc", Some(&doc), None).unwrap();

        assert_eq!(assets, 0);
        assert_eq!(skipped, vec!["secret.txt".to_string()]);
        let archive = MdzArchive::open(bytes).unwrap();
        assert!(archive.read_text("index.md").unwrap().contains("![x](secret.txt)"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn resolves_local_file_urls() {
        assert_eq!(
            file_url_to_path("file:///tmp/My%20Photo.png").as_deref(),
            Some("/tmp/My%20Photo.png")
        );
        assert_eq!(
            file_url_to_path("file://localhost/tmp/a.png").as_deref(),
            Some("/tmp/a.png")
        );
        assert_eq!(file_url_to_path("https://example.com/a.png"), None);
    }

    #[test]
    fn rejects_windows_traversal_shapes_and_reports_reserved_names() {
        let root = Path::new("/tmp/root");
        assert!(safe_extract_path(root, "docs/.. /evil.md").is_err());
        assert!(safe_extract_path(root, "docs/../evil.md").is_err());
        assert!(safe_extract_path(root, "docs/a:b.md").is_err());
        assert!(is_windows_reserved_segment("CON.txt"));
        assert!(is_windows_reserved_segment("com1.png"));
        assert!(is_windows_reserved_segment("LPT9"));
        assert!(!is_windows_reserved_segment("console.txt"));
    }

    #[test]
    fn imports_archive_to_new_folder_and_returns_entry_path() {
        let dir = make_temp_dir("mdz-import");
        let bytes = mdzip_core::create(
            [
                ("guide/start.md", "# Hi\n\n![a](../images/a.png)\n".as_bytes()),
                ("images/a.png", b"A"),
            ],
            &CreateOptions::new().entry_point("guide/start.md"),
        )
        .unwrap();
        let archive_path = dir.join("bundle.mdz");
        std::fs::write(&archive_path, bytes).unwrap();
        let destination = dir.join("out");

        let result = import_mdzip_sync(archive_path.to_str().unwrap(), destination.to_str().unwrap()).unwrap();

        assert_eq!(result.files, 3);
        assert_eq!(std::fs::read(destination.join("images/a.png")).unwrap(), b"A");
        assert!(destination.join("manifest.json").is_file());
        assert_eq!(
            std::fs::read_to_string(&result.entry_path).unwrap(),
            "# Hi\n\n![a](../images/a.png)\n"
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_a_non_empty_destination_without_extracting() {
        let dir = make_temp_dir("mdz-import-busy");
        let bytes = mdzip_core::create([("index.md", b"# Hi\n" as &[u8])], &CreateOptions::new()).unwrap();
        let archive_path = dir.join("bundle.mdz");
        std::fs::write(&archive_path, bytes).unwrap();
        let destination = dir.join("out");
        write_file(&destination.join("keep.txt"), b"keep");

        let result = import_mdzip_sync(archive_path.to_str().unwrap(), destination.to_str().unwrap());

        assert!(result.is_err(), "expected a non-empty destination to be rejected");
        assert_eq!(std::fs::read(destination.join("keep.txt")).unwrap(), b"keep");
        assert!(!destination.join("index.md").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn rejects_archives_with_unsafe_entry_paths() {
        let dir = make_temp_dir("mdz-import-unsafe");
        let archive_path = dir.join("evil.mdz");
        write_raw_zip(&archive_path, &[("index.md", b"# Hi"), ("../evil.md", b"boom")]);
        let destination = dir.join("out");

        let result = import_mdzip_sync(archive_path.to_str().unwrap(), destination.to_str().unwrap());

        let error = result.expect_err("unsafe archive should be rejected");
        assert!(error.contains("ERR_PATH_TRAVERSAL"), "{error}");
        assert!(!destination.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reports_a_missing_declared_entry_point() {
        let dir = make_temp_dir("mdz-import-entry");
        let archive_path = dir.join("broken.mdz");
        let manifest = r#"{"spec":{"name":"mdzip-spec","version":"1.2.0"},"entryPoint":"missing.md"}"#;
        write_raw_zip(
            &archive_path,
            &[("index.md", b"# Hi"), ("manifest.json", manifest.as_bytes())],
        );
        let destination = dir.join("out");

        let result = import_mdzip_sync(archive_path.to_str().unwrap(), destination.to_str().unwrap());

        let error = result.expect_err("missing entry point should be rejected");
        assert!(error.contains("ERR_ENTRYPOINT_MISSING"), "{error}");
        assert!(!destination.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
