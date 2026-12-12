import { describe, expect, it } from "vitest";
import { resolveLocale, translate } from "$lib/i18n";

describe("resolveLocale", () => {
  it("keeps a supported locale and normalizes a regional variant", () => {
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("en-US")).toBe("en");
  });

  it("falls back to the system locale for unknown values", () => {
    expect(resolveLocale("de-DE")).toBe("en");
    expect(resolveLocale("")).toBe("en");
  });

  it("resolves the system sentinel", () => {
    expect(resolveLocale("system")).toBe("en");
  });
});

describe("translate", () => {
  it("reads a seeded message", () => {
    expect(translate("common.copyFailed")).toBe("Could not copy to the clipboard");
  });

  it("interpolates values", () => {
    expect(translate("dictionary.removeLanguage", { code: "en-US" })).toBe("Remove en-US");
  });

  it("keeps ICU plural formatting", () => {
    expect(translate("findReplace.tabs", { count: 1 })).toBe("1 tab");
    expect(translate("findReplace.tabs", { count: 3 })).toBe("3 tabs");
  });
});
