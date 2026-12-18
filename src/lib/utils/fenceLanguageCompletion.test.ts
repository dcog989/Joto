import { autocompletion, closeCompletion, completionStatus, startCompletion } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { armFenceLanguagePicker, fenceCursorPlugin, fenceLanguageCompletion } from "./fenceLanguageCompletion";

async function waitFor(predicate: () => boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("condition was not met");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("fenceLanguageCompletion", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("drops the cursor into the block when the language picker is dismissed", async () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const doc = "```\n\n```";
    const state = EditorState.create({
      doc,
      selection: { anchor: 3 },
      extensions: [fenceCursorPlugin, autocompletion({ override: [fenceLanguageCompletion], activateOnTyping: false })],
    });
    const view = new EditorView({ state, parent });

    expect(armFenceLanguagePicker(view, 1)).toBe(true);
    startCompletion(view);
    await waitFor(() => completionStatus(view.state) === "active");
    closeCompletion(view);
    const contentLine = view.state.doc.line(2);
    await waitFor(() => view.state.selection.main.head === contentLine.to);

    expect(view.state.selection.main.head).toBe(contentLine.to);
    view.destroy();
  });

  it("returns false when the picker plugin is not installed", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const view = new EditorView({ state: EditorState.create({ doc: "```" }), parent });
    expect(armFenceLanguagePicker(view, 1)).toBe(false);
    view.destroy();
  });
});
