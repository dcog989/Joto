import { describe, expect, it } from "vitest";
import { toSentenceCase } from "./clientTransforms/case";
import {
  addCheckboxes,
  addNumbers,
  decreaseHeading,
  increaseHeading,
  toggleBlockquote,
  toggleBullets,
  toggleCodeFence,
} from "./clientTransforms/markdown";
import { smartParagraphs, tokenizeSentences } from "./clientTransforms/paragraphs";
import { reflowParagraphs } from "./clientTransforms/reflow";
import { addLineNumbers, unindentLines, wrapQuotes } from "./clientTransforms/whitespace";

describe("client text transforms", () => {
  it("handles contractions, decimals, abbreviations and ellipses when sentence-splitting", () => {
    expect(tokenizeSentences("Hi. 3.14 is pi. Done.")).toEqual(["Hi.", "3.14 is pi.", "Done."]);
    expect(tokenizeSentences("Don't worry. This is fine. Another sentence.")).toEqual([
      "Don't worry.",
      "This is fine.",
      "Another sentence.",
    ]);
    expect(tokenizeSentences("Use e.g. apples now. Next sentence here.")).toEqual([
      "Use e.g. apples now.",
      "Next sentence here.",
    ]);
    expect(tokenizeSentences("Wait... Really? Yes.")).toEqual(["Wait...", "Really?", "Yes."]);
  });

  it("leaves list/code structure alone while splitting prose", () => {
    const list = "# Title\n\n- one.\n- two.\n- three.";
    expect(smartParagraphs(list)).toBe(list);

    const code = "```\nconst a = 1.\nconst b = 2.\n```\nThis is text. Another sentence.";
    expect(smartParagraphs(code)).toBe(code);
    expect(smartParagraphs("")).toBe("");
  });

  it("preserves task markers in sentence case and bullet toggles", () => {
    expect(toSentenceCase("- [ ] hello WORLD")).toBe("- [ ] Hello world");
    expect(toggleBullets("- [ ] a\n- [x] b")).toBe("a\nb");
  });

  it("toggles blockquotes without nesting already-quoted lines", () => {
    expect(toggleBlockquote("> a\nb")).toBe("> a\n> b");
    expect(toggleBlockquote("> a\n> b")).toBe("a\nb");
  });

  it("changes heading levels while keeping indentation and the H6 cap", () => {
    expect(increaseHeading("  ## Title")).toBe("  ### Title");
    expect(decreaseHeading("  ## Title")).toBe("  # Title");
    expect(increaseHeading("###### H6")).toBe("###### H6");
  });

  it("unwraps a code fence with a trailing newline", () => {
    expect(toggleCodeFence("```js\ncode\n```\n")).toBe("code\n");
  });

  it("keeps indentation in numbering and unindents tabbed lines", () => {
    expect(addNumbers("  - a\n    - b")).toBe("  1. a\n    2. b");
    expect(addCheckboxes("  - a\n    - b")).toBe("  - [ ] a\n    - [ ] b");
    expect(addLineNumbers("  a\n    b")).toBe("  1. a\n    2. b");
    expect(wrapQuotes("  foo  ")).toBe('  "foo"');
    expect(unindentLines("\tfoo\n    bar", 2)).toBe("foo\n  bar");
  });
});

describe("reflowParagraphs", () => {
  it("wraps list items and blockquotes with structural prefixes", () => {
    expect(reflowParagraphs("- one two three four five six seven", 16)).toBe(
      "- one two three\n  four five six\n  seven",
    );
    expect(reflowParagraphs("> one two three four five six", 16)).toBe("> one two three\n> four five six");
  });

  it("leaves hard breaks, headings, tables, code and frontmatter untouched", () => {
    const hardBreak = "one two  \nthree four five six seven";
    expect(reflowParagraphs(hardBreak, 16)).toBe(hardBreak);
    const heading = "# one two three four five six";
    expect(reflowParagraphs(heading, 16)).toBe(heading);
    const table = "| a | b |\n|---|---|\n| one two | three four five six |";
    expect(reflowParagraphs(table, 16)).toBe(table);
    const code = "```\none two three four five six seven\n```";
    expect(reflowParagraphs(code, 16)).toBe(code);
    const frontmatter = "---\ntitle: one two three four five six\n---\n\nbody one two three four";
    expect(reflowParagraphs(frontmatter, 16)).toBe(
      "---\ntitle: one two three four five six\n---\n\nbody one two\nthree four",
    );
  });

  it("keeps inline markup atomic", () => {
    expect(reflowParagraphs("one **two three** four five six", 12)).toBe("one\n**two three**\nfour five\nsix");
  });
});
