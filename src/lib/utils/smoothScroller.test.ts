import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SmoothScroller } from "./smoothScroller";

const rafCallbacks = new Map<number, FrameRequestCallback>();
let nextRaf = 1;

function createScrollElement(initial = 0): HTMLElement {
  const el = document.createElement("div");
  let top = initial;
  Object.defineProperty(el, "scrollTop", {
    get: () => top,
    set: (value: number) => {
      top = value;
    },
    configurable: true,
  });
  return el;
}

describe("SmoothScroller", () => {
  beforeEach(() => {
    rafCallbacks.clear();
    nextRaf = 1;
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextRaf++;
      rafCallbacks.set(id, cb);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => {
      rafCallbacks.delete(id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("cancels an active animation when an instant scroll takes over", () => {
    const scroller = new SmoothScroller();
    const el = createScrollElement();
    scroller.scrollTo(el, 200);
    expect(rafCallbacks.size).toBe(1);

    el.scrollTop = 120; // mid-animation
    scroller.scrollTo(el, 0, true);
    expect(el.scrollTop).toBe(0);
    expect(rafCallbacks.size).toBe(0);
  });

  it("cancels an active animation when the new target is already within threshold", () => {
    const scroller = new SmoothScroller();
    const el = createScrollElement();
    scroller.scrollTo(el, 200);
    expect(rafCallbacks.size).toBe(1);

    scroller.scrollTo(el, 0);
    expect(rafCallbacks.size).toBe(0);
  });
});
