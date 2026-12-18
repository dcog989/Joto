import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const renderMarkdownMock = vi.fn();
const cachePreviewHeadingsMock = vi.fn();

vi.mock("$lib/utils/markdownRust", () => ({
  renderMarkdown: (...args: unknown[]) => renderMarkdownMock(...args),
}));
vi.mock("$lib/utils/logger", () => ({
  logger: { editor: { debug: vi.fn() } },
}));
vi.mock("$lib/stores/previewHeadings.svelte", () => ({
  cachePreviewHeadings: (...args: unknown[]) => cachePreviewHeadingsMock(...args),
}));

import { CONFIG } from "./config";
import { PreviewRenderer } from "./previewRenderer.svelte";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("PreviewRenderer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("drops a stale render when a newer schedule wins", async () => {
    const first = deferred<{ html: string; headings: [] }>();
    const second = deferred<{ html: string; headings: [] }>();
    renderMarkdownMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

    const onContentRendered = vi.fn();
    const onRenderSettled = vi.fn();
    const renderer = new PreviewRenderer({ onContentRendered, onRenderSettled });

    renderer.scheduleRender("first", "gfm", null, "dark");
    await vi.advanceTimersByTimeAsync(CONFIG.PERFORMANCE.PREVIEW_RENDER_DEBOUNCE_MS);

    const cancel = renderer.scheduleRender("second", "gfm", null, "dark");
    await vi.advanceTimersByTimeAsync(CONFIG.PERFORMANCE.PREVIEW_RENDER_DEBOUNCE_MS);

    second.resolve({ html: "<p>second</p>", headings: [] });
    await flushMicrotasks();
    expect(renderer.htmlContent).toBe("<p>second</p>");
    expect(renderer.renderRevision).toBe(1);
    expect(onContentRendered).toHaveBeenCalledTimes(1);
    expect(onRenderSettled).toHaveBeenCalledTimes(1);

    first.resolve({ html: "<p>first</p>", headings: [] });
    await flushMicrotasks();
    expect(renderer.htmlContent).toBe("<p>second</p>");
    expect(renderer.renderRevision).toBe(1);
    expect(onContentRendered).toHaveBeenCalledTimes(1);
    expect(onRenderSettled).toHaveBeenCalledTimes(1);

    cancel();
  });

  it("drops an in-flight render after a tab switch", async () => {
    const pending = deferred<{ html: string; headings: [] }>();
    renderMarkdownMock.mockReturnValueOnce(pending.promise);

    const onContentRendered = vi.fn();
    const onRenderSettled = vi.fn();
    const renderer = new PreviewRenderer({ onContentRendered, onRenderSettled });
    renderer.onTabSwitch("tab-a");
    renderer.scheduleRender("first", "gfm", null, "dark");
    await vi.advanceTimersByTimeAsync(CONFIG.PERFORMANCE.PREVIEW_RENDER_DEBOUNCE_MS);

    renderer.onTabSwitch("tab-b");
    pending.resolve({ html: "<p>first</p>", headings: [] });
    await flushMicrotasks();

    expect(renderer.htmlContent).toBe("");
    expect(onContentRendered).not.toHaveBeenCalled();
    expect(onRenderSettled).not.toHaveBeenCalled();
  });
});
