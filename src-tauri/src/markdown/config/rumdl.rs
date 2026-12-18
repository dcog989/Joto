use crate::utils::MutexExt;
use rumdl_lib::config::{Config, ConfigLoaded, SourcedConfig, default_registry};
use rumdl_lib::rule::Rule;
use rumdl_lib::rules::{all_rules, filter_rules};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

struct CachedState {
    config_path: Option<PathBuf>,
    config_mtime: Option<SystemTime>,
    config: Arc<Config>,
    rules: Arc<Vec<Box<dyn Rule>>>,
}

static CACHE: Mutex<Option<CachedState>> = Mutex::new(None);

/// Cached user-level config path, refreshed only when the remembered path
/// disappears. Avoids re-running full discovery (~6 `path.exists()` calls)
/// on every lint/format invocation for file-less buffers.
static USER_CONFIG_PATH: Mutex<Option<Option<PathBuf>>> = Mutex::new(None);

type RulesPair = (Arc<Config>, Arc<Vec<Box<dyn Rule>>>);
type RulesResult = Result<RulesPair, String>;

fn default_rules_impl() -> RulesPair {
    let config = rumdl_lib::config::Config::default();
    let all = all_rules(&config);
    let filtered = filter_rules(&all, &config.global);
    (Arc::new(config), Arc::new(filtered))
}

/// Load default config + filtered rules (no config file discovery).
/// Rules are created once and cached with OnceLock.
pub fn load_default_rules() -> &'static RulesPair {
    static DEFAULT: std::sync::OnceLock<RulesPair> = std::sync::OnceLock::new();
    DEFAULT.get_or_init(default_rules_impl)
}

fn load_full_state(project_root: &Path, cfg_path: &Path) -> RulesResult {
    let loaded = SourcedConfig::<ConfigLoaded>::load_sourced_for_path(cfg_path, project_root)
        .map_err(|e| format!("Failed to load rumdl config: {}", e))?;
    let registry = default_registry();
    let (config, _warnings) = loaded
        .validate_into(registry)
        .map_err(|e| format!("Config validation failed: {}", e))?;

    let all = all_rules(&config);
    let filtered = filter_rules(&all, &config.global);

    Ok((Arc::new(config), Arc::new(filtered)))
}

/// Discover user-level rumdl config path.
///
/// Checks (in order):
/// 1. Platform config dir (`~/.config/rumdl/` on Linux, `%APPDATA%/rumdl/` on Windows)
///    for `rumdl.toml` and `.rumdl.toml`
/// 2. Home directory for `~/.rumdl.toml` and `~/rumdl.toml`
pub fn discover_user_config_path() -> Option<PathBuf> {
    // Platform config dir (XDG on Linux, APPDATA on Windows)
    if let Some(config_dir) = dirs::config_dir() {
        let rumdl_config_dir = config_dir.join("rumdl");
        for name in &[".rumdl.toml", "rumdl.toml"] {
            let path = rumdl_config_dir.join(name);
            if path.exists() {
                return Some(path);
            }
        }
    }

    // Home directory dotfile fallback
    if let Some(home) = dirs::home_dir() {
        for name in &[".rumdl.toml", "rumdl.toml"] {
            let path = home.join(name);
            if path.exists() {
                return Some(path);
            }
        }
    }

    None
}

/// Resolve the user-level rumdl config path with caching.
///
/// The first call performs full discovery; subsequent calls reuse the cached
/// result as long as the remembered path still exists, re-discovering only if
/// it disappears. Note that a config file created *after* the first discovery
/// is not picked up until restart or until the remembered path is deleted.
fn user_config_path() -> Option<PathBuf> {
    let mut cached = USER_CONFIG_PATH.lock_or_recover();
    if let Some(Some(path)) = cached.as_ref()
        && path.exists()
    {
        return Some(path.clone());
    }
    let discovered = discover_user_config_path();
    *cached = Some(discovered.clone());
    discovered
}

/// Discover the rumdl config path for a given file directory and project root,
/// falling back to user-level config if no project config is found.
pub fn discover_config_path(file_dir: &Path, project_root: &Path) -> Option<PathBuf> {
    SourcedConfig::<ConfigLoaded>::discover_config_for_dir(file_dir, project_root).or_else(discover_user_config_path)
}

/// Scope of the rumdl config file being edited.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RumdlConfigScope {
    /// Config scoped to the current document/project (discovered upward from
    /// the file, or `<project_root>/.rumdl.toml` to be created).
    Project,
    /// User-level config (e.g. `~/.config/rumdl/rumdl.toml`).
    User,
}

impl RumdlConfigScope {
    pub fn from_str(s: Option<&str>) -> Self {
        match s {
            Some("user") => Self::User,
            _ => Self::Project,
        }
    }
}

/// Resolve the target rumdl config file for editing.
///
/// Project scope: the discovered project config, or `<project_root>/.rumdl.toml`
/// (to be created) if none exists. For a file-less document the project root
/// falls back to the file's directory or the home directory.
/// User scope: the discovered user config, or the canonical platform config
/// location (e.g. `~/.config/rumdl/rumdl.toml`) if none exists.
pub fn resolve_config_target(
    file_path: Option<&Path>,
    project_root: Option<&Path>,
    scope: RumdlConfigScope,
) -> PathBuf {
    match scope {
        RumdlConfigScope::User => user_config_default_target(project_root),
        RumdlConfigScope::Project => match file_path {
            Some(fp) => {
                let file_dir = fp.parent().unwrap_or_else(|| Path::new(""));
                let pr = project_root.unwrap_or(file_dir);
                SourcedConfig::<ConfigLoaded>::discover_config_for_dir(file_dir, pr)
                    .unwrap_or_else(|| pr.join(".rumdl.toml"))
            },
            None => {
                let home = dirs::home_dir().unwrap_or_default();
                project_root.unwrap_or(&home).join(".rumdl.toml")
            },
        },
    }
}

fn user_config_default_target(project_root: Option<&Path>) -> PathBuf {
    discover_user_config_path().unwrap_or_else(|| {
        dirs::config_dir()
            .map(|d| d.join("rumdl").join("rumdl.toml"))
            .unwrap_or_else(|| {
                let home = dirs::home_dir().unwrap_or_default();
                project_root.unwrap_or(&home).join(".rumdl.toml")
            })
    })
}

/// The config file currently in effect for the given file, if any.
///
/// Unlike `resolve_config_target`, this never invents a path to create; it
/// reports the config the linter actually loaded (project or user fallback).
pub fn loaded_config_path(file_path: Option<&Path>, project_root: Option<&Path>) -> Option<PathBuf> {
    match file_path {
        Some(fp) => {
            let file_dir = fp.parent().unwrap_or_else(|| Path::new(""));
            let pr = project_root.unwrap_or(file_dir);
            discover_config_path(file_dir, pr)
        },
        None => match project_root {
            Some(root) => discover_config_path(root, root),
            None => discover_user_config_path(),
        },
    }
}

/// Validate rumdl config content without writing to the target file.
///
/// Parses and validates the content exactly as the linter would, using a
/// temporary file co-located with the target so relative `extends` paths
/// resolve identically. The temp file is removed before returning.
pub fn validate_config_content(content: &str, project_root: &Path, target: &Path) -> Result<(), String> {
    let dir = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let unique = format!(
        "{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or_default()
    );
    let tmp = dir.join(format!(".rumdl-validate-{unique}.toml"));

    std::fs::write(&tmp, content).map_err(|e| format!("Failed to write temp config: {}", e))?;
    let result = load_full_state(project_root, &tmp);
    let _ = std::fs::remove_file(&tmp);
    result.map(|_| ())
}

/// Load rumdl config + filtered rules, using a cache that invalidates when
/// the discovered config file's path or mtime changes. Applies to both
/// file-backed and file-less (unsaved buffer) invocations.
pub fn load_rules_for_file(file_path: Option<&Path>, project_root: Option<&Path>) -> RulesResult {
    match file_path {
        Some(fp) => {
            let file_dir = fp.parent().unwrap_or_else(|| Path::new(""));
            let pr = project_root.unwrap_or(file_dir);
            load_rumdl_rules(file_dir, pr)
        },
        None => match project_root {
            Some(root) => load_rumdl_rules(root, root),
            None => {
                let home = dirs::home_dir().unwrap_or_default();
                load_cached_rules(user_config_path(), &home)
            },
        },
    }
}

pub fn load_rumdl_rules(file_dir: &Path, project_root: &Path) -> RulesResult {
    let candidate_path =
        SourcedConfig::<ConfigLoaded>::discover_config_for_dir(file_dir, project_root).or_else(user_config_path);
    load_cached_rules(candidate_path, project_root)
}

/// Build (or fetch from cache) filtered rules for a candidate config path.
///
/// The fast path compares the candidate path and its mtime against the cache
/// and returns the existing config + rules without re-parsing or rebuilding.
fn load_cached_rules(candidate_path: Option<PathBuf>, project_root: &Path) -> RulesResult {
    let candidate_mtime = candidate_path
        .as_ref()
        .and_then(|p| p.metadata().ok())
        .and_then(|m| m.modified().ok());

    // Check cache by (path, mtime).
    {
        let cache = CACHE.lock_or_recover();
        if let Some(cached) = cache.as_ref()
            && cached.config_path == candidate_path
            && cached.config_mtime == candidate_mtime
        {
            return Ok((Arc::clone(&cached.config), Arc::clone(&cached.rules)));
        }
    }

    // Slow path: build config outside the lock.
    let (config, rules) = if let Some(ref cp) = candidate_path {
        load_full_state(project_root, cp)?
    } else {
        let (c, r) = load_default_rules();
        (Arc::clone(c), Arc::clone(r))
    };

    // Store in cache.
    let mut cache = CACHE.lock_or_recover();
    *cache = Some(CachedState {
        config_path: candidate_path,
        config_mtime: candidate_mtime,
        config: Arc::clone(&config),
        rules: Arc::clone(&rules),
    });

    Ok((config, rules))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::test_util::make_temp_dir;
    use std::fs;

    #[test]
    fn resolve_config_target_uses_existing_project_config() {
        let dir = make_temp_dir("target-exists");
        fs::write(dir.join(".rumdl.toml"), "[global]\n").unwrap();
        let file = dir.join("notes").join("doc.md");

        let target = resolve_config_target(Some(&file), Some(&dir), RumdlConfigScope::Project);

        assert_eq!(target, dir.join(".rumdl.toml"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn resolve_config_target_falls_back_to_project_dotfile() {
        let dir = make_temp_dir("target-create");
        let file = dir.join("doc.md");

        let target = resolve_config_target(Some(&file), Some(&dir), RumdlConfigScope::Project);

        assert_eq!(target, dir.join(".rumdl.toml"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn resolve_config_target_anchors_on_the_file_directory_without_a_project_root() {
        let dir = make_temp_dir("target-no-root");
        let file = dir.join("doc.md");

        let target = resolve_config_target(Some(&file), None, RumdlConfigScope::Project);

        assert_eq!(target, dir.join(".rumdl.toml"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn resolve_config_target_uses_the_project_root_for_a_file_less_document() {
        let dir = make_temp_dir("target-no-file");

        let target = resolve_config_target(None, Some(&dir), RumdlConfigScope::Project);

        assert_eq!(target, dir.join(".rumdl.toml"));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn validate_config_content_accepts_valid_toml() {
        let dir = make_temp_dir("validate-ok");
        let target = dir.join(".rumdl.toml");

        let result = validate_config_content("[global]\ndisable = [\"MD013\"]\n", &dir, &target);

        assert!(result.is_ok());
        assert!(!target.exists(), "validate must not write to the target");
        assert!(
            fs::read_dir(&dir).unwrap().next().is_none(),
            "validate must clean up its temp file"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn validate_config_content_rejects_invalid_toml() {
        let dir = make_temp_dir("validate-bad");
        let target = dir.join(".rumdl.toml");

        let result = validate_config_content("[global\ninvalid", &dir, &target);

        assert!(result.is_err());
        assert!(!target.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn file_less_documents_use_the_workspace_config() {
        let dir = make_temp_dir("fileless-workspace");
        fs::write(dir.join(".rumdl.toml"), "[global]\ndisable = [\"all\"]\n").unwrap();

        let (_, rules) = load_rules_for_file(None, Some(&dir)).unwrap();
        assert!(rules.is_empty(), "workspace config should disable all rules");

        assert_eq!(
            loaded_config_path(None, Some(&dir)),
            Some(dir.join(".rumdl.toml")),
            "the workspace config should be the loaded config"
        );
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn cached_rules_reload_when_config_content_or_path_changes() {
        let first = make_temp_dir("cache-first");
        let first_file = first.join("doc.md");
        let first_config = first.join(".rumdl.toml");
        fs::write(&first_config, "[global]\ndisable = [\"all\"]\n").unwrap();

        let (_, rules) = load_rules_for_file(Some(&first_file), Some(&first)).unwrap();
        assert!(rules.is_empty(), "disable-all config should produce no rules");

        fs::write(&first_config, "[global]\n").unwrap();
        let new_time = std::time::SystemTime::now() + std::time::Duration::from_secs(5);
        fs::File::open(&first_config).unwrap().set_modified(new_time).unwrap();

        let (_, reloaded) = load_rules_for_file(Some(&first_file), Some(&first)).unwrap();
        assert!(!reloaded.is_empty(), "mtime change must invalidate the cached rules");

        let second = make_temp_dir("cache-second");
        let second_file = second.join("doc.md");
        fs::write(second.join(".rumdl.toml"), "[global]\ndisable = [\"all\"]\n").unwrap();

        let (_, switched) = load_rules_for_file(Some(&second_file), Some(&second)).unwrap();
        assert!(
            switched.is_empty(),
            "config path change must invalidate the cached rules"
        );

        fs::remove_dir_all(&first).unwrap();
        fs::remove_dir_all(&second).unwrap();
    }
}
