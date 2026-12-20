import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tooltipStore } from "$lib/stores/tooltipStore.svelte";
import { cancelPendingTooltips, tooltip } from "./tooltip";

const ADVANCE_PAST_DELAY_MS = 5000;

function hover(node: HTMLElement) {
  node.dispatchEvent(new MouseEvent("mouseenter", { clientX: 1, clientY: 1 }));
}

function mountTooltip() {
  const node = document.createElement("button");
  document.body.appendChild(node);
  return { node, cleanup: tooltip("Show File Tree")(node) };
}

describe("tooltip attachment", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    tooltipStore.visible = false;
  });

  afterEach(() => {
    cancelPendingTooltips();
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = "";
  });

  it("does not show while the window is unfocused", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const { node, cleanup } = mountTooltip();

    hover(node);
    vi.advanceTimersByTime(ADVANCE_PAST_DELAY_MS);

    expect(tooltipStore.visible).toBe(false);
    cleanup();
  });

  it("does not show after the window-exit cleanup", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { node, cleanup } = mountTooltip();

    hover(node);
    cancelPendingTooltips();
    vi.advanceTimersByTime(ADVANCE_PAST_DELAY_MS);

    expect(tooltipStore.visible).toBe(false);
    cleanup();
  });

  it("shows while the window is focused", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const { node, cleanup } = mountTooltip();

    hover(node);
    vi.advanceTimersByTime(ADVANCE_PAST_DELAY_MS);

    expect(tooltipStore.visible).toBe(true);
    cleanup();
  });

  it("keeps the visible tooltip when an unrelated node is destroyed", () => {
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const first = mountTooltip();
    const second = mountTooltip();

    hover(second.node);
    vi.advanceTimersByTime(ADVANCE_PAST_DELAY_MS);
    expect(tooltipStore.visible).toBe(true);

    first.cleanup();
    expect(tooltipStore.visible).toBe(true);
    second.cleanup();
  });
});
