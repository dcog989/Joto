import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/utils/backend", () => ({
  callBackend: vi.fn(),
}));

import { callBackend } from "$lib/utils/backend";
import {
  clearFileHistory,
  fileHistoryStore,
  loadFileHistory,
  removeFromFileHistory,
  retargetFileHistoryUnder,
} from "./fileHistoryStore.svelte";
import { settingsState } from "./settingsState.svelte";

const mockedCallBackend = vi.mocked(callBackend);

describe("loadFileHistory", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fileHistoryStore.files = [];
    fileHistoryStore.isLoaded = false;
    settingsState.fileHistoryLimit = 2;
  });

  it("applies the file history limit to the restored rows", async () => {
    mockedCallBackend.mockResolvedValue(["/a.md", "/b.md", "/c.md"] as never);

    await loadFileHistory();

    expect(fileHistoryStore.files).toEqual(["/a.md", "/b.md"]);
  });

  it("reloads a forced call even though the history is already loaded", async () => {
    mockedCallBackend.mockResolvedValue(["/a.md"] as never);
    await loadFileHistory();

    mockedCallBackend.mockResolvedValue(["/b.md"] as never);
    await loadFileHistory(true);

    expect(fileHistoryStore.files).toEqual(["/b.md"]);
  });

  it("keeps the store retryable when loading fails", async () => {
    fileHistoryStore.files = ["/kept.md"];
    mockedCallBackend.mockRejectedValueOnce(new Error("database locked"));

    await expect(loadFileHistory()).resolves.toBe(false);
    expect(fileHistoryStore.files).toEqual(["/kept.md"]);
    expect(fileHistoryStore.isLoaded).toBe(false);
  });
});

describe("file history mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fileHistoryStore.files = ["/a.md", "/b.md", "/c.md"];
    fileHistoryStore.isLoaded = true;
  });

  it("restores a removed entry when the backend delete fails", async () => {
    mockedCallBackend.mockRejectedValueOnce(new Error("database locked"));

    await expect(removeFromFileHistory("/b.md")).resolves.toBe(false);
    expect(fileHistoryStore.files).toEqual(["/a.md", "/b.md", "/c.md"]);
  });

  it("restores the history when clearing fails", async () => {
    mockedCallBackend.mockRejectedValueOnce(new Error("database locked"));

    await expect(clearFileHistory()).rejects.toThrow("database locked");
    expect(fileHistoryStore.files).toEqual(["/a.md", "/b.md", "/c.md"]);
  });
});

describe("retargetFileHistoryUnder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedCallBackend.mockResolvedValue(undefined as never);
    settingsState.fileHistoryLimit = 10;
    fileHistoryStore.files = ["/docs", "/docs/a.md", "/docs-old/b.md", "/other.md"];
  });

  it("rewrites the folder and its children without touching a sibling prefix", async () => {
    await retargetFileHistoryUnder("/docs", "/archive");

    expect(new Set(fileHistoryStore.files)).toEqual(
      new Set(["/archive", "/archive/a.md", "/docs-old/b.md", "/other.md"]),
    );
    expect(fileHistoryStore.files).toHaveLength(4);
  });
});
