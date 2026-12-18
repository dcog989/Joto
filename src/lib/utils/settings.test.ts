import { beforeEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => ({
  saves: [] as Array<Record<string, unknown>>,
  inFlight: 0,
  overlap: false,
  gate: Promise.resolve(),
  failSaves: false,
  loadSucceeds: true,
  savedSettings: {} as Record<string, unknown>,
}));

vi.mock("$lib/i18n", () => ({
  translate: (key: string) => key,
  SYSTEM_LOCALE: "system",
  SUPPORTED_LOCALES: ["en"],
}));
vi.mock("./themes", () => ({ applyThemeCss: vi.fn() }));
vi.mock("$lib/stores/appState.svelte", () => ({ appState: { osPlatform: "linux" } }));
vi.mock("$lib/stores/settingsState.svelte", () => ({
  settingsState: {
    activeTheme: "One X",
    splitView: true,
    editorFontSize: 14,
    locale: "system",
    customShortcuts: {} as Record<string, string>,
    languageDictionaries: ["en-US"] as string[],
    harperLinters: {} as Record<string, boolean>,
  },
  syncThemeFromSystem: vi.fn(),
}));
vi.mock("./backend", () => ({
  callBackendSafe: vi.fn(
    async (
      command: string,
      args: { settings: Record<string, unknown> },
      _context: string,
      options?: { onError?: (err: unknown) => void },
    ) => {
      if (command === "load_settings") {
        return backend.loadSucceeds ? backend.savedSettings : null;
      }
      if (command !== "save_settings") return null;
      if (backend.inFlight > 0) backend.overlap = true;
      backend.inFlight++;
      backend.saves.push(args.settings);
      try {
        await backend.gate;
        if (backend.failSaves) options?.onError?.(new Error("disk full"));
        return null;
      } finally {
        backend.inFlight--;
      }
    },
  ),
}));

import { settingsState } from "$lib/stores/settingsState.svelte";
import { coerceSettingValue, initSettings, saveSettingsNow } from "./settings";

describe("settings persistence", () => {
  beforeEach(async () => {
    backend.saves.length = 0;
    backend.inFlight = 0;
    backend.overlap = false;
    backend.gate = Promise.resolve();
    backend.failSaves = false;
    backend.loadSucceeds = true;
    backend.savedSettings = {};

    settingsState.splitView = true;
    settingsState.editorFontSize = 14;
    settingsState.customShortcuts = {};
    settingsState.languageDictionaries = ["en-US"];
    settingsState.harperLinters = {};

    await initSettings();
  });

  it("does not write defaults after a failed settings load", async () => {
    backend.loadSucceeds = false;
    expect(await initSettings()).toBe(false);

    settingsState.splitView = false;
    await saveSettingsNow();

    expect(backend.saves).toHaveLength(0);
  });

  it("drops invalid nested values instead of passing them to consumers", async () => {
    backend.savedSettings = {
      customShortcuts: { "file.save": 42, "file.open": "ctrl+o" },
      languageDictionaries: ["en-US", 7],
      harperLinters: { rule: "yes", checked: true },
    };

    expect(await initSettings()).toBe(true);
    expect(settingsState.customShortcuts).toEqual({ "file.open": "ctrl+o" });
    expect(settingsState.languageDictionaries).toEqual(["en-US"]);
    expect(settingsState.harperLinters).toEqual({ checked: true });
  });

  it("retries a failed write instead of treating it as saved", async () => {
    backend.failSaves = true;
    settingsState.splitView = false;

    await saveSettingsNow();
    await saveSettingsNow();
    expect(backend.saves).toHaveLength(2);

    backend.failSaves = false;
    await saveSettingsNow();
    expect(backend.saves).toHaveLength(3);

    await saveSettingsNow();
    expect(backend.saves).toHaveLength(3);
  });

  it("writes the newest snapshot after the in-flight write finishes", async () => {
    let release: (() => void) | undefined;
    backend.gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    settingsState.splitView = false;
    const first = saveSettingsNow();
    await Promise.resolve();
    await Promise.resolve();
    expect(backend.saves).toHaveLength(1);

    settingsState.editorFontSize = 18;
    const second = saveSettingsNow();
    release?.();
    await Promise.all([first, second]);

    expect(backend.overlap).toBe(false);
    expect(backend.saves).toHaveLength(2);
    expect(JSON.stringify(backend.saves[1])).toContain('"editorFontSize":18');
  });
});

describe("coerceSettingValue", () => {
  it("replaces values of the wrong type with the fallback", () => {
    expect(coerceSettingValue("fast", 850)).toBe(850);
    expect(coerceSettingValue(true, 14)).toBe(14);
    expect(coerceSettingValue(42, "monospace")).toBe("monospace");
  });

  it("coerces numeric strings but rejects non-finite numbers", () => {
    expect(coerceSettingValue("42", 14)).toBe(42);
    expect(coerceSettingValue("0", 14)).toBe(0);
    expect(coerceSettingValue("", 14)).toBe(14);
    expect(coerceSettingValue(Number.NaN, 14)).toBe(14);
    expect(coerceSettingValue("Infinity", 14)).toBe(14);
  });

  it("keeps arrays and objects only when the fallback has the same shape", () => {
    expect(coerceSettingValue(["en-US"], ["en-GB"])).toEqual(["en-US"]);
    expect(coerceSettingValue({ a: 1 }, { b: 2 })).toEqual({ a: 1 });
    expect(coerceSettingValue(null, { b: 2 })).toEqual({ b: 2 });
  });
});
