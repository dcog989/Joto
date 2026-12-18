import { describe, expect, it } from "vitest";
import {
  exportFileName,
  exportTitle,
  formatFileSize,
  getFilename,
  isMarkdownFile,
  isMarkdownTab,
  isValidFileName,
  resolveRenamedName,
} from "./fileValidation";

describe("getFilename", () => {
  it("extracts the trailing path segment on both separators", () => {
    expect(getFilename("/home/user/doc.md")).toBe("doc.md");
    expect(getFilename("C:\\Docs\\notes.txt")).toBe("notes.txt");
    expect(getFilename("doc.md")).toBe("doc.md");
  });

  it("returns an empty string for a trailing separator", () => {
    expect(getFilename("/home/user/")).toBe("");
  });
});

describe("formatFileSize", () => {
  it("returns 0 KB for zero bytes", () => {
    expect(formatFileSize(0)).toBe("0 KB");
  });

  it("rounds up to tenths below 1 KB", () => {
    expect(formatFileSize(1)).toBe("0.1 KB");
    expect(formatFileSize(512)).toBe("0.5 KB");
  });

  it("rounds up to whole KB from 1 KB to < 1 MB", () => {
    expect(formatFileSize(1024)).toBe("1 KB");
    expect(formatFileSize(1500)).toBe("2 KB");
  });

  it("rounds up to tenths for MB and GB", () => {
    expect(formatFileSize(1024 * 1024)).toBe("1 MB");
    expect(formatFileSize(1024 * 1024 * 1536)).toBe("1.5 GB");
  });
});

describe("isMarkdownFile", () => {
  it("accepts markdown extensions", () => {
    expect(isMarkdownFile("a.md")).toBe(true);
    expect(isMarkdownFile("a.markdown")).toBe(true);
    expect(isMarkdownFile("a.mkd")).toBe(true);
  });

  it("rejects extensionless files", () => {
    expect(isMarkdownFile("New-1")).toBe(false);
    expect(isMarkdownFile("Makefile")).toBe(false);
  });

  it("rejects non-markdown extensions", () => {
    expect(isMarkdownFile("a.txt")).toBe(false);
    expect(isMarkdownFile("a.md.js")).toBe(false);
  });
});

describe("isValidFileName", () => {
  it("accepts a plain name", () => {
    expect(isValidFileName("notes.md")).toBe(true);
    expect(isValidFileName("my notes (2).md")).toBe(true);
  });

  it("rejects names that would move the file out of its folder", () => {
    expect(isValidFileName("../notes")).toBe(false);
    expect(isValidFileName("sub/notes.md")).toBe(false);
    expect(isValidFileName("C:\\notes.md")).toBe(false);
    expect(isValidFileName(".")).toBe(false);
    expect(isValidFileName("..")).toBe(false);
  });
});

describe("resolveRenamedName", () => {
  it("keeps the old extension when the new name has none", () => {
    expect(resolveRenamedName("notes.md", "ideas")).toBe("ideas.md");
  });

  it("keeps the extension the user typed", () => {
    expect(resolveRenamedName("notes.md", "ideas.txt")).toBe("ideas.txt");
  });

  it("does not invent an extension when the old name had none", () => {
    expect(resolveRenamedName("README", "GUIDE")).toBe("GUIDE");
  });

  it("treats a leading dot as part of a hidden name, not an extension", () => {
    expect(resolveRenamedName(".env", "config")).toBe("config");
    expect(resolveRenamedName(".bashrc", "notes")).toBe("notes");
  });

  it("replaces a trailing dot with the preserved extension", () => {
    expect(resolveRenamedName("notes.md", "ideas.")).toBe("ideas.md");
    expect(resolveRenamedName("notes.md", ".hidden")).toBe(".hidden");
  });
});

describe("export filename helpers", () => {
  it("strips an extension only when the title is the file name", () => {
    expect(exportTitle("notes.md", "/docs/notes.md")).toBe("notes");
    expect(exportTitle("1. Intro", "/docs/notes.md")).toBe("1. Intro");
    expect(exportTitle("Chapter 3.1", null)).toBe("Chapter 3.1");
  });

  it("sanitizes separators and illegal characters for the default file name", () => {
    expect(exportFileName("1. Intro", "/docs/notes.md", "html")).toBe("1. Intro.html");
    expect(exportFileName("Q1/Q2 Review", null, "epub")).toBe("Q1_Q2 Review.epub");
  });
});

describe("isMarkdownTab", () => {
  it("prefers the explicit file type over the path", () => {
    expect(isMarkdownTab({ path: "/home/user/notes.txt", preferredExtension: "md" })).toBe(true);
    expect(isMarkdownTab({ path: "/home/user/notes.md", preferredExtension: "txt" })).toBe(false);
  });

  it("falls back to the path, and treats an untitled tab as Markdown", () => {
    expect(isMarkdownTab({ path: "/home/user/notes.txt" })).toBe(false);
    expect(isMarkdownTab({ path: "/home/user/notes.md" })).toBe(true);
    expect(isMarkdownTab({ path: null })).toBe(true);
    expect(isMarkdownTab(undefined)).toBe(true);
  });
});
