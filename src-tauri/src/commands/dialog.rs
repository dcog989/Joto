use serde::Deserialize;
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::FsExt;

#[derive(Debug, Deserialize)]
pub struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

/// Open a file or folder picker parented to the calling window.
///
/// The dialog plugin only parents `open` on Windows and macOS; on Linux the
/// parentless XDG-portal dialog is titled after the portal process and is not
/// modal to the app window.
#[tauri::command]
pub async fn open_dialog(
    window: WebviewWindow,
    title: String,
    filters: Option<Vec<DialogFilter>>,
    directory: Option<bool>,
    default_path: Option<String>,
) -> Option<String> {
    let mut builder = window.dialog().file().set_parent(&window).set_title(title);
    if let Some(path) = default_path.filter(|path| !path.is_empty()) {
        builder = builder.set_directory(path);
    }
    if directory.unwrap_or(false) {
        return builder.blocking_pick_folder().map(|path| path.to_string());
    }
    for filter in filters.unwrap_or_default() {
        let extensions: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
        builder = builder.add_filter(filter.name, &extensions);
    }
    let path = builder.blocking_pick_file()?;
    if let Ok(path_buf) = path.clone().into_path() {
        if let Some(scope) = window.try_fs_scope()
            && let Err(error) = scope.allow_file(&path_buf)
        {
            log::warn!("Failed to add dialog path to the FS scope: {error}");
        }
        if let Err(error) = window.state::<tauri::scope::Scopes>().allow_file(&path_buf) {
            log::warn!("Failed to add dialog path to the Tauri scope: {error}");
        }
    }
    Some(path.to_string())
}
