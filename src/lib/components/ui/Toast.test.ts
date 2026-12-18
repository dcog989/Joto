import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { showToast, toastStore } from "$lib/stores/toastStore.svelte";
import Toast from "./Toast.svelte";

vi.mock("svelte/transition", () => ({
  fly: () => ({ duration: 0 }),
}));

describe("Toast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    toastStore.toasts = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    toastStore.toasts = [];
  });

  it("starts the dismissal timer when a toast is added", async () => {
    render(Toast);
    showToast("success", "Saved", 1000);
    await tick();

    vi.advanceTimersByTime(999);
    expect(toastStore.toasts).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(toastStore.toasts).toHaveLength(0);
  });
});
