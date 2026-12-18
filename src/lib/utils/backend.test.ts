import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  from: vi.fn(),
  handle: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("./errorHandling", () => ({ AppError: { from: mocks.from, handle: mocks.handle } }));
vi.mock("./logger", () => ({ logger: { app: { debug: vi.fn(), error: mocks.logError } } }));

import { callBackendSafe } from "./backend";

describe("callBackendSafe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoke.mockRejectedValue(new Error("backend failed"));
    mocks.from.mockImplementation((_context: string, error: unknown) => error);
  });

  it("handles the original error when onError throws", async () => {
    await expect(
      callBackendSafe("load_settings", {}, "Settings:Load", {
        onError: () => {
          throw new Error("callback failed");
        },
      }),
    ).resolves.toBeNull();

    expect(mocks.handle).toHaveBeenCalledOnce();
    expect(mocks.logError).toHaveBeenCalledOnce();
  });
});
