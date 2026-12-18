import { describe, expect, it } from "vitest";
import { buildExportHtml } from "./exportTemplates";

describe("buildExportHtml", () => {
  it("escapes the title and theme attribute", () => {
    const html = buildExportHtml("<Title>", "<p>Body</p>", 'dark" onload="x', "sans-serif", ":root{}");

    expect(html).toContain("<title>&lt;Title&gt;</title>");
    expect(html).toContain('data-theme="dark&quot; onload=&quot;x"');
  });

  it("cannot close the style element from the font family", () => {
    const html = buildExportHtml("Title", "<p>Body</p>", "dark", "</style><script>alert(1)</script>", ":root{}");

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("</style><");
    expect(html).toContain("font-family: /stylescriptalert(1)/script;");
  });
});
