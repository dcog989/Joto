import { describe, expect, it, vi } from "vitest";
import { createSplitResize } from "./splitResize.svelte";

function pointerEvent(type: string, clientX: number): PointerEvent {
  const event = new Event(type) as PointerEvent;
  Object.defineProperty(event, "clientX", { value: clientX });
  Object.defineProperty(event, "clientY", { value: 0 });
  return event;
}

describe("createSplitResize", () => {
  it("stops resizing when the pointer is canceled", () => {
    const setValue = vi.fn();
    const resize = createSplitResize({
      getValue: () => 0.5,
      setValue,
      getIsVertical: () => true,
    });
    resize.registerContainer({
      getBoundingClientRect: () => ({ width: 200, height: 200 }),
    } as unknown as HTMLElement);

    resize.startResize({
      preventDefault: vi.fn(),
      clientX: 0,
      clientY: 0,
      pointerId: 1,
      currentTarget: null,
    } as unknown as PointerEvent);

    window.dispatchEvent(pointerEvent("pointermove", 50));
    expect(setValue).toHaveBeenLastCalledWith(0.75);

    window.dispatchEvent(pointerEvent("pointercancel", 50));
    setValue.mockClear();

    window.dispatchEvent(pointerEvent("pointermove", 100));
    expect(setValue).not.toHaveBeenCalled();
    expect(document.body.style.cursor).toBe("default");
    resize.cleanup();
  });
});
