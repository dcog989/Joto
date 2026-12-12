use std::collections::BTreeSet;

/// Installed font families for the settings font picker.
///
/// Async so the font database scan runs off the thread that draws the window.
#[tauri::command]
pub async fn list_font_families() -> Vec<String> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();

    let mut families = BTreeSet::new();
    for face in db.faces() {
        // A face carries one localised name per locale; the first is the family
        // name CSS resolves when the value is applied to the editor.
        if let Some((family, _)) = face.families.first()
            && !family.is_empty()
            && !family.starts_with('.')
        {
            families.insert(family.clone());
        }
    }
    families.into_iter().collect()
}
