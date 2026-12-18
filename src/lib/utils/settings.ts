import { type AppLocale, SUPPORTED_LOCALES, SYSTEM_LOCALE, translate } from "$lib/i18n";
import { appState } from "$lib/stores/appState.svelte";
import { settingsState, syncThemeFromSystem } from "$lib/stores/settingsState.svelte";
import { callBackendSafe } from "./backend";
import { applyThemeCss } from "./themes";
import { debounce } from "./timing";

const SETTINGS_EXCLUDED_KEYS = new Set([
  "activeTabId",
  "isTabSwitching",
  "osPlatform",
  "availableThemes",
  "themeVariants",
  "systemAccentColor",
  "writerMode",
]);

// Runtime analytics are persisted, but changes to them alone never trigger a
// save. They ride along with the next settings save and are force-flushed on
// close (saveSettingsNow).
const SETTINGS_RUNTIME_KEYS = new Set(["commandUsage", "commandUsageCounts"]);

let lastSavedState: string = "";
// Includes the runtime keys, so close-time force saves stay a no-op when
// nothing changed since the last write.
let lastSavedFullState: string = "";
// False unless initSettings loaded the file (a missing file counts as loaded).
// No caller may write defaults over a file whose read failed.
let settingsLoaded = false;

const RECORD_VALUE_CHECKERS: Record<string, (value: unknown) => boolean> = {
  customShortcuts: (value) => typeof value === "string",
  harperLinters: (value) => typeof value === "boolean",
  commandUsage: (value) => typeof value === "number" && Number.isFinite(value),
  commandUsageCounts: (value) => typeof value === "number" && Number.isFinite(value),
  commandPaletteSortDirections: (value) => value === "asc" || value === "desc",
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function coerceLoadedSetting(key: string, value: unknown, fallback: unknown): unknown {
  const coerced = coerceSettingValue(value, fallback);
  const checkRecordValue = RECORD_VALUE_CHECKERS[key];
  if (checkRecordValue && isPlainRecord(coerced)) {
    return Object.fromEntries(Object.entries(coerced).filter(([, item]) => checkRecordValue(item)));
  }
  if (Array.isArray(coerced) && Array.isArray(fallback) && fallback.every((item) => typeof item === "string")) {
    return coerced.filter((item): item is string => typeof item === "string");
  }
  return coerced;
}

function getSettingsObject(includeRuntime: boolean): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const key in settingsState) {
    if (SETTINGS_EXCLUDED_KEYS.has(key)) continue;
    if (!includeRuntime && SETTINGS_RUNTIME_KEYS.has(key)) continue;
    settings[key] = (settingsState as Record<string, unknown>)[key];
  }
  return settings;
}

/**
 * Validates a value loaded from settings.toml against the expected type of the
 * runtime default. Wrong types are coerced when safely possible (numeric
 * strings) or replaced with the default, so a hand-edited file with a bad value
 * can never flow an invalid type into the state and break consumers.
 */
export function coerceSettingValue(value: unknown, fallback: unknown): unknown {
  const expected = typeof fallback;

  if (expected === "number") {
    if (typeof value === "number") return Number.isFinite(value) ? value : fallback;
    if (typeof value === "string" && value.trim() !== "") {
      const num = Number(value);
      if (Number.isFinite(num)) return num;
    }
    return fallback;
  }

  if (expected === "boolean") {
    return typeof value === "boolean" ? value : fallback;
  }

  if (expected === "string") {
    return typeof value === "string" ? value : fallback;
  }

  if (Array.isArray(fallback)) {
    return Array.isArray(value) ? value : fallback;
  }

  if (expected === "object") {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : fallback;
  }

  return fallback;
}

/** Returns false when the file could not be read, so callers must not write the
 *  defaults back over it. A missing file is a successful load and yields `{}`. */
export async function initSettings(): Promise<boolean> {
  const [saved, appInfo, systemAccent] = await Promise.all([
    callBackendSafe("load_settings", {}, "Settings:Load", {
      userMessage: translate("error.failedToLoadSettings"),
    }),
    callBackendSafe("get_app_info", {}, "Settings:AppInfo", {
      showToast: false,
      userMessage: translate("error.failedToGetAppInfo"),
    }),
    callBackendSafe("get_system_accent_color", {}, "Settings:Load", {
      showToast: false,
      userMessage: translate("error.failedToLoadSettings"),
    }),
  ]);

  if (systemAccent) {
    settingsState.systemAccentColor = systemAccent;
  }

  if (appInfo?.os_platform) {
    appState.osPlatform = appInfo.os_platform as "windows" | "linux" | "macos";
  }

  if (saved && Object.keys(saved).length > 0) {
    Object.keys(saved).forEach((key) => {
      if (!SETTINGS_EXCLUDED_KEYS.has(key) && Object.hasOwn(settingsState, key)) {
        (settingsState as Record<string, unknown>)[key] = coerceLoadedSetting(
          key,
          saved[key],
          (settingsState as Record<string, unknown>)[key],
        );
      }
    });
  }

  if (settingsState.locale !== SYSTEM_LOCALE && !SUPPORTED_LOCALES.includes(settingsState.locale as AppLocale)) {
    settingsState.locale = SYSTEM_LOCALE;
  }

  // Delivered with the settings so the first frame is already themed.
  const startupThemeCss = (saved as Record<string, unknown> | null)?.themeCss;
  if (typeof startupThemeCss === "string" && startupThemeCss) {
    applyThemeCss(settingsState.activeTheme, startupThemeCss);
  }

  syncThemeFromSystem();

  settingsLoaded = saved !== null;
  lastSavedState = JSON.stringify(getSettingsObject(false));
  lastSavedFullState = JSON.stringify(getSettingsObject(true));
  return settingsLoaded;
}

// Writes run one at a time so a slower, older snapshot cannot finish last.
let saveInFlight: Promise<void> = Promise.resolve();

async function writeSettings(force = false): Promise<void> {
  if (!settingsLoaded) return;
  const settingsToSave = getSettingsObject(true);
  const serialized = JSON.stringify(settingsToSave);
  const comparable = JSON.stringify(getSettingsObject(false));

  // Runtime analytics alone never trigger a write; a forced save (close) still
  // skips the write when nothing at all changed since the last one.
  if (force ? serialized === lastSavedFullState : comparable === lastSavedState) {
    return;
  }

  let failed = false;
  await callBackendSafe("save_settings", { settings: settingsToSave }, "Settings:Save", {
    showToast: false,
    userMessage: translate("error.failedToSaveSettings"),
    onError: () => {
      failed = true;
    },
  });
  // A failed write must stay unsaved so the next save retries it. The command
  // returns nothing, so null means both success and failure; the error callback
  // is the only signal.
  if (!failed) {
    lastSavedState = comparable;
    lastSavedFullState = serialized;
  }
}

function saveSettingsImmediate(force = false): Promise<void> {
  const next = saveInFlight.then(() => writeSettings(force));
  // Keep the queue usable even if a write rejects.
  saveInFlight = next.catch(() => {});
  return next;
}

// Persists settings. Runtime analytics (command usage) never trigger a write
// on their own; they ride along whenever another change writes the file.
export const saveSettings = debounce(saveSettingsImmediate, 500);

export function saveSettingsNow(): Promise<void> {
  (saveSettings as { clear?: () => void }).clear?.();
  return saveSettingsImmediate(true);
}
