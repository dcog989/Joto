import { describe, expect, it, vi } from "vitest";

vi.mock("$lib/i18n", () => ({ translate: (key: string) => key }));
vi.mock("./backend", () => ({ callBackendSafe: vi.fn() }));

import { buildCustomAccentCss } from "./themes";

describe("buildCustomAccentCss", () => {
  it("accepts hex colours and trims whitespace", () => {
    expect(buildCustomAccentCss(" #a1B2c3 ")).toContain("--accent-primary: #a1B2c3 !important;");
    expect(buildCustomAccentCss("#abc")).toContain("--accent-primary: #abc !important;");
  });

  it("rejects values that could break out of the stylesheet", () => {
    expect(buildCustomAccentCss("")).toBe("");
    expect(buildCustomAccentCss("red")).toBe("");
    expect(buildCustomAccentCss("#fff; } body { display: none } :root {")).toBe("");
    expect(buildCustomAccentCss("#12345")).toBe("");
    expect(buildCustomAccentCss("#gggggg")).toBe("");
  });
});
