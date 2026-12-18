import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { smartBacktickHandler } from "./handlers";

function typeText(view: EditorView, text: string): boolean {
  const selection = view.state.selection.main;
  const handler = view.state.facet(EditorView.inputHandler)[0];
  const handled = handler(view, selection.from, selection.to, text, () => view.state.update({}));
  if (!handled) {
    view.dispatch({
      changes: { from: selection.from, to: selection.to, insert: text },
      selection: { anchor: selection.from + text.length },
    });
  }
  return handled;
}

describe("smartBacktickHandler", () => {
  it("skips the auto-inserted closing backtick after inline code content", () => {
    const view = new EditorView({
      state: EditorState.create({ doc: "", extensions: [smartBacktickHandler] }),
    });

    typeText(view, "`");
    typeText(view, "code");
    expect(typeText(view, "`")).toBe(true);

    expect(view.state.doc.toString()).toBe("`code`");
    expect(view.state.selection.main.head).toBe(6);
    view.destroy();
  });
});
