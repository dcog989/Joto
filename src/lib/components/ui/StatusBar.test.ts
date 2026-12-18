import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { editorStore } from "$lib/stores/editorStoreCore.svelte";
import type { EditorTab } from "$lib/stores/editorTypes";
import { appContext } from "$lib/stores/state.svelte";
import StatusBar from "./StatusBar.svelte";

function tab(overrides: Partial<EditorTab> = {}): EditorTab {
  return {
    id: "t1",
    title: "notes.md",
    content: "# Notes\n",
    lastSavedHash: "",
    isDirty: false,
    path: "/docs/notes.md",
    sizeBytes: 8,
    wordCount: 1,
    lineCount: 1,
    widestColumn: 8,
    cursor: { anchor: 0, head: 0 },
    lineEnding: "LF",
    encoding: "UTF-8",
    hasBom: false,
    ...overrides,
  };
}

describe("StatusBar", () => {
  beforeEach(() => {
    editorStore.tabs = [tab()];
    appContext.app.activeTabId = "t1";
  });

  afterEach(() => {
    editorStore.tabs = [];
    appContext.app.activeTabId = null;
  });

  it("marks a saved tab dirty when its line ending is toggled", async () => {
    render(StatusBar);

    await fireEvent.click(screen.getByText("LF"));

    expect(editorStore.tabs[0].lineEnding).toBe("CRLF");
    expect(editorStore.tabs[0].isDirty).toBe(true);
  });

  it("does not mark an untitled clean tab dirty when its line ending is toggled", async () => {
    editorStore.tabs = [tab({ path: null })];
    render(StatusBar);

    await fireEvent.click(screen.getByText("LF"));

    expect(editorStore.tabs[0].lineEnding).toBe("CRLF");
    expect(editorStore.tabs[0].isDirty).toBe(false);
  });
});
