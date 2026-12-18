import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getActiveEditorView: vi.fn(),
}));

vi.mock("$lib/stores/interfaceStore.svelte", () => ({ toggleRumdlConfig: vi.fn() }));
vi.mock("$lib/utils/editorCommands", () => ({ getActiveEditorView: mocks.getActiveEditorView }));
vi.mock("$lib/utils/date", () => ({ getCurrentDate: () => "2026-01-01" }));
vi.mock("$lib/utils/smartTitle", () => ({ extractSmartTitle: () => null }));
vi.mock("./helpers", () => ({ isCurrentFileMarkdown: () => true }));

import { markdownCommands } from "./markdownCommands";

const insertFrontmatter = markdownCommands.find((command) => command.id === "markdown.insertFrontmatter")?.handler;

describe("markdown.insertFrontmatter", () => {
  it("does nothing when brace-style JSON frontmatter is already present", () => {
    const dispatch = vi.fn();
    mocks.getActiveEditorView.mockReturnValue({
      state: { doc: { line: () => ({ text: "{" }), length: 4, toString: () => "{\n}" } },
      dispatch,
      focus: vi.fn(),
    });

    expect(insertFrontmatter?.()).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  });
});
