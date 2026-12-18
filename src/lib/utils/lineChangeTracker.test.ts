import { afterEach, describe, expect, it, vi } from "vitest";
import { LineChangeTracker } from "./lineChangeTracker.svelte";

describe("LineChangeTracker", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records changed lines and fades them after the timespan", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1000);

    const tracker = new LineChangeTracker();
    tracker.recordChanges([2]);
    expect(tracker.getLineAlpha(2, 10, 10)).toBeCloseTo(1, 5);
    expect(tracker.hasActiveHighlights(10)).toBe(true);

    now.mockReturnValue(11001);
    expect(tracker.getLineAlpha(2, 10, 10)).toBe(0);
    expect(tracker.hasActiveHighlights(10)).toBe(false);
  });

  it("keeps the newest timestamp when mapped lines collide", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1000);
    const tracker = new LineChangeTracker();
    tracker.recordChanges([1]);

    now.mockReturnValue(2000);
    tracker.recordChanges([2]);
    tracker.mapLines((line) => (line === 1 || line === 2 ? 1 : null));

    expect(tracker.getLineAlpha(1, 10, 10)).toBeCloseTo(1, 5);
    expect(tracker.getLineAlpha(2, 10, 10)).toBe(0);
  });

  it("maps deletion markers and keeps the newest timestamp on collision", () => {
    const now = vi.spyOn(Date, "now");
    now.mockReturnValue(1000);
    const tracker = new LineChangeTracker();
    tracker.recordDeletion(1);

    now.mockReturnValue(2000);
    tracker.recordDeletion(2);
    tracker.mapLines((line) => (line === 1 || line === 2 ? 3 : null));

    expect(tracker.getDeletionAlpha(3, 10, 10)).toBeCloseTo(1, 5);
    expect(tracker.getDeletionAlpha(1, 10, 10)).toBe(0);
  });

  it("clears and removes tracked lines", () => {
    const tracker = new LineChangeTracker();
    tracker.recordChanges([1, 2]);
    tracker.recordDeletion(3);
    tracker.removeLines([1, 3]);
    expect(tracker.getLineAlpha(1, 0, 10)).toBe(0);
    expect(tracker.getLineAlpha(2, 0, 10)).toBeGreaterThan(0);
    expect(tracker.getDeletionAlpha(3, 0, 10)).toBe(0);
    tracker.clear();
    expect(tracker.getLineAlpha(2, 0, 10)).toBe(0);
  });
});
