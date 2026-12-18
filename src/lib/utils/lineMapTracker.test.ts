import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFIG } from "./config";
import { LineMapTracker } from "./lineMapTracker";

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  private readonly callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    FakeResizeObserver.instances.push(this);
  }

  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}

  trigger(): void {
    this.callback([], this as unknown as ResizeObserver);
  }
}

const rafCallbacks = new Map<number, FrameRequestCallback>();
let nextRaf = 1;

describe("LineMapTracker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeResizeObserver.instances = [];
    rafCallbacks.clear();
    nextRaf = 1;
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function flushRaf(): void {
    const pending = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    for (const cb of pending) cb(performance.now());
  }

  it("rebuilds the map on every resize, not only the first one", () => {
    const onUpdate = vi.fn();
    const tracker = new LineMapTracker(onUpdate);
    tracker.setTarget(document.createElement("div"));
    const observer = FakeResizeObserver.instances[0];
    if (!observer) throw new Error("expected observer");

    observer.trigger();
    vi.advanceTimersByTime(CONFIG.PERFORMANCE.SCROLL_SYNC_RESIZE_DEBOUNCE_MS);
    flushRaf();
    expect(onUpdate).toHaveBeenCalledTimes(1);

    observer.trigger();
    vi.advanceTimersByTime(CONFIG.PERFORMANCE.SCROLL_SYNC_RESIZE_DEBOUNCE_MS);
    flushRaf();
    expect(onUpdate).toHaveBeenCalledTimes(2);
  });

  it("drops a pending resize update when the target is cleared", () => {
    const onUpdate = vi.fn();
    const tracker = new LineMapTracker(onUpdate);
    tracker.setTarget(document.createElement("div"));
    const observer = FakeResizeObserver.instances[0];
    if (!observer) throw new Error("expected observer");

    observer.trigger();
    tracker.setTarget(null);
    vi.advanceTimersByTime(CONFIG.PERFORMANCE.SCROLL_SYNC_RESIZE_DEBOUNCE_MS);
    flushRaf();

    expect(onUpdate).not.toHaveBeenCalled();
  });
});
