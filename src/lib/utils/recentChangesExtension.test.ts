import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appContext } from "$lib/stores/state.svelte";
import { LineChangeTracker } from "$lib/utils/lineChangeTracker.svelte";
import { createRecentChangesHighlighter } from "./recentChangesExtension";

const settings = appContext.settings;

/** The tracking plugin plus the gutter; tracking off leaves only the gutter. */
const TRACKING_EXTENSIONS = 2;

describe("createRecentChangesHighlighter", () => {
  const count = settings.recentChangesCount;
  const timespan = settings.recentChangesTimespan;

  afterEach(() => {
    settings.recentChangesCount = count;
    settings.recentChangesTimespan = timespan;
  });

  it("keeps tracking when the timespan means unlimited", () => {
    settings.recentChangesCount = 16;
    settings.recentChangesTimespan = 0;

    expect(createRecentChangesHighlighter(new LineChangeTracker())).toHaveLength(TRACKING_EXTENSIONS);
  });

  it("drops tracking when recent changes are disabled", () => {
    settings.recentChangesCount = 0;
    settings.recentChangesTimespan = 600;

    expect(createRecentChangesHighlighter(new LineChangeTracker())).toHaveLength(TRACKING_EXTENSIONS - 1);
  });
});

describe("recent change tracking in a view", () => {
  const originalGetClientRects = Range.prototype.getClientRects;
  const originalGetBoundingClientRect = Element.prototype.getBoundingClientRect;
  const count = settings.recentChangesCount;
  const timespan = settings.recentChangesTimespan;

  beforeEach(() => {
    Range.prototype.getClientRects = () =>
      [
        { left: 0, right: 800, top: 0, bottom: 20, width: 800, height: 20, x: 0, y: 0, toJSON: () => ({}) },
      ] as unknown as DOMRectList;
    Element.prototype.getBoundingClientRect = () =>
      ({ left: 0, right: 800, top: 0, bottom: 20, width: 800, height: 20, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    settings.recentChangesCount = 16;
    settings.recentChangesTimespan = 0;
  });

  afterEach(() => {
    Range.prototype.getClientRects = originalGetClientRects;
    Element.prototype.getBoundingClientRect = originalGetBoundingClientRect;
    settings.recentChangesCount = count;
    settings.recentChangesTimespan = timespan;
    document.body.innerHTML = "";
  });

  function createView(tracker: LineChangeTracker, doc: string) {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const state = EditorState.create({
      doc,
      extensions: [createRecentChangesHighlighter(tracker)],
    });
    return new EditorView({ state, parent });
  }

  it("remaps tracked lines through a forced sync without treating it as a user edit", () => {
    const tracker = new LineChangeTracker();
    tracker.recordChanges([2]);
    const view = createView(tracker, "aa\nbb\ncc\n");

    view.dispatch({ changes: { from: 3, insert: "\n" }, userEvent: "input.type.sync" });

    expect(tracker.getLineAlpha(2, 0, 16)).toBe(0);
    expect(tracker.getLineAlpha(3, 0, 16)).toBeGreaterThan(0);
    view.destroy();
  });

  it("records a deletion marker when a non-blank line is deleted", () => {
    const tracker = new LineChangeTracker();
    const view = createView(tracker, "aa\nbb\ncc\n");

    view.dispatch({ changes: { from: 3, to: 6 }, userEvent: "delete.backward" });

    expect(tracker.getDeletionAlpha(2, 0, 16)).toBeGreaterThan(0);
    view.destroy();
  });
});
