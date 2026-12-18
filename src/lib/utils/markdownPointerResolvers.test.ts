import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";
import { maskedLinkPointer, wrapBoundaryPointer } from "./markdownPointerResolvers";

function createView(doc: string, anchor = 0) {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const state = EditorState.create({
    doc,
    selection: { anchor },
    extensions: [markdown({ base: markdownLanguage })],
  });
  return new EditorView({ state, parent });
}

describe("maskedLinkPointer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("defers a masked link click to mouseup and lands after the link", () => {
    const doc = "see [site](https://example.com) end\n";
    const view = createView(doc);
    const clickPos = doc.indexOf("https");
    const linkEnd = doc.indexOf(")") + 1;
    vi.spyOn(view, "posAndSideAtCoords").mockReturnValue({ pos: clickPos, assoc: 1 });

    const action = maskedLinkPointer(view, new MouseEvent("mousedown"));

    expect(action).toEqual({ target: linkEnd, apply: "mouseup" });
    expect(maskedLinkPointer(view, new MouseEvent("mousedown", { shiftKey: true }))).toBeNull();
    view.destroy();
  });

  it("does not snap clicks when the link is already revealed", () => {
    const doc = "see [site](https://example.com) end\n";
    const view = createView(doc, doc.indexOf("site"));
    vi.spyOn(view, "posAndSideAtCoords").mockReturnValue({ pos: doc.indexOf("https"), assoc: 1 });

    expect(maskedLinkPointer(view, new MouseEvent("mousedown"))).toBeNull();
    view.destroy();
  });
});

describe("wrapBoundaryPointer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("snaps past a closing marker at the end of a logical line in a microtask", () => {
    const doc = "`code`\n";
    const view = createView(doc);
    const markerStart = doc.indexOf("`", 1);
    vi.spyOn(view, "posAndSideAtCoords").mockReturnValue({ pos: markerStart, assoc: 1 });

    expect(wrapBoundaryPointer(view, new MouseEvent("mousedown"))).toEqual({
      target: doc.indexOf("\n"),
      assoc: -1,
      apply: "microtask",
      expectedHead: markerStart,
    });
    view.destroy();
  });

  it("moves the caret back before a marker when the click resolved to the row below", () => {
    const doc = "`code` more\n";
    const view = createView(doc);
    const afterMarker = doc.indexOf("`", 1) + 1;
    vi.spyOn(view, "posAndSideAtCoords").mockReturnValue({ pos: afterMarker, assoc: 1 });
    vi.spyOn(view, "coordsAtPos").mockReturnValue({ top: 100, bottom: 120, left: 0, right: 10 });

    expect(wrapBoundaryPointer(view, new MouseEvent("mousedown", { clientY: 0 }))).toEqual({
      target: afterMarker - 1,
      assoc: -1,
      apply: "microtask",
      expectedHead: afterMarker,
    });
    view.destroy();
  });
});
