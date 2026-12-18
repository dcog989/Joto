use std::path::PathBuf;
use std::sync::OnceLock;

#[derive(Debug)]
pub struct PortableConfig {
    is_portable: bool,
    data_dir: Option<PathBuf>,
}

impl PortableConfig {
    pub fn is_portable(&self) -> bool {
        self.is_portable
    }

    pub fn data_dir(&self) -> Option<&PathBuf> {
        self.data_dir.as_ref()
    }
}

static PORTABLE_CONFIG: OnceLock<PortableConfig> = OnceLock::new();

pub fn is_portable_mode() -> bool {
    PORTABLE_CONFIG.get().is_some_and(|c| c.is_portable)
}

/// Directory portable mode treats as the application's install location.
///
/// An AppImage runs from a temporary squashfs mount (`/tmp/.mount_*`), so
/// `current_exe()` does not point at the file the user installed. The AppImage
/// runtime exposes its real path through the `APPIMAGE` environment variable.
fn install_dir() -> Option<PathBuf> {
    install_dir_from(
        std::env::var_os("APPIMAGE").map(PathBuf::from),
        std::env::current_exe().ok(),
    )
}

fn install_dir_from(appimage: Option<PathBuf>, current_exe: Option<PathBuf>) -> Option<PathBuf> {
    if let Some(appimage) = appimage
        && appimage.is_file()
    {
        return appimage.parent().map(PathBuf::from);
    }
    current_exe?.parent().map(PathBuf::from)
}

pub fn detect_portable_mode() -> PortableConfig {
    portable_config_for(install_dir())
}

fn portable_config_for(install_dir: Option<PathBuf>) -> PortableConfig {
    let Some(install_dir) = install_dir else {
        eprintln!("[WARN] Could not determine install directory — portable mode disabled");
        return PortableConfig {
            is_portable: false,
            data_dir: None,
        };
    };
    let portable_marker = install_dir.join(".portable");

    if portable_marker.exists() {
        PortableConfig {
            is_portable: true,
            data_dir: Some(install_dir.join("Data")),
        }
    } else {
        PortableConfig {
            is_portable: false,
            data_dir: None,
        }
    }
}

pub fn init_portable_config(config: PortableConfig) {
    PORTABLE_CONFIG
        .set(config)
        .expect("PORTABLE_CONFIG set called more than once");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::test_util::make_temp_dir;
    use std::fs;

    #[test]
    fn portable_marker_selects_data_dir() {
        let dir = make_temp_dir("portable-on");
        fs::write(dir.join(".portable"), "").unwrap();

        let config = portable_config_for(Some(dir.clone()));

        let expected = dir.join("Data");
        assert!(config.is_portable());
        assert_eq!(config.data_dir(), Some(&expected));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn no_marker_disables_portable_mode() {
        let dir = make_temp_dir("portable-off");

        let config = portable_config_for(Some(dir.clone()));

        assert!(!config.is_portable());
        assert!(config.data_dir().is_none());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn appimage_path_wins_over_current_exe() {
        let dir = make_temp_dir("portable-appimage");
        let appimage = dir.join("Joto.AppImage");
        fs::write(&appimage, b"binary").unwrap();
        let exe = dir.join("other/Joto");

        let resolved = install_dir_from(Some(appimage), Some(exe)).unwrap();

        assert_eq!(resolved, dir);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn missing_appimage_file_falls_back_to_current_exe() {
        let dir = make_temp_dir("portable-fallback");
        let exe = dir.join("bin/Joto");

        let resolved = install_dir_from(Some(dir.join("missing.AppImage")), Some(exe)).unwrap();

        assert_eq!(resolved, dir.join("bin"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
