import { CONFIG } from "$lib/utils/config";

/**
 * Owns the preview resize observation that invalidates the editor<->preview
 * line map. Resize events debounce, then coalesce onto a single animation
 * frame, before invoking the rebuild callback.
 */
export class LineMapTracker {
  private resizeObserver: ResizeObserver | null = null;
  private updateTimer: ReturnType<typeof setTimeout> | null = null;
  private rafId: number | null = null;

  constructor(private readonly onUpdate: () => void) {}

  setTarget(target: HTMLElement | null): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.updateTimer !== null) {
      clearTimeout(this.updateTimer);
      this.updateTimer = null;
    }
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (!target) return;

    this.resizeObserver = new ResizeObserver(() => {
      if (this.updateTimer !== null) clearTimeout(this.updateTimer);
      this.updateTimer = setTimeout(() => {
        this.updateTimer = null;
        this.rafId = requestAnimationFrame(() => {
          this.rafId = null;
          this.onUpdate();
        });
      }, CONFIG.PERFORMANCE.SCROLL_SYNC_RESIZE_DEBOUNCE_MS);
    });
    this.resizeObserver.observe(target);
  }
}
