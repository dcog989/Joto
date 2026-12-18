import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/utils/backend", () => ({
  callBackend: vi.fn().mockResolvedValue(undefined),
}));

import { callBackend } from "$lib/utils/backend";
import {
  addBookmark,
  type Bookmark,
  bookmarkStore,
  deleteBookmark,
  loadBookmarks,
  pruneBookmarksUnder,
  retargetBookmarksUnder,
  updateBookmark,
} from "./bookmarkStore.svelte";

const mockedCallBackend = vi.mocked(callBackend);

function makeBookmark(overrides: Partial<Bookmark>): Bookmark {
  return {
    id: "b1",
    path: "/a.md",
    title: "A",
    tags: [],
    created: "2026-01-01",
    last_accessed: null,
    ...overrides,
  };
}

describe("updateBookmark", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bookmarkStore.isLoaded = false;
    bookmarkStore.bookmarks = [
      makeBookmark({ id: "b1", path: "/old.md" }),
      makeBookmark({ id: "b2", path: "/new.md" }),
    ];
  });

  it("replaces the bookmark that still holds the new path without deleting it first", async () => {
    await updateBookmark("b1", "Renamed", [], "/new.md");

    expect(mockedCallBackend.mock.calls.some(([command]) => command === "delete_bookmark")).toBe(false);
    const added = mockedCallBackend.mock.calls.find(([command]) => command === "add_bookmark");
    expect(added?.[1]).toEqual({
      bookmark: expect.objectContaining({ id: "b1", path: "/new.md", title: "Renamed" }),
    });
    expect(bookmarkStore.bookmarks).toHaveLength(1);
    expect(bookmarkStore.bookmarks[0]).toMatchObject({ id: "b1", path: "/new.md", title: "Renamed" });
  });

  it("leaves other bookmarks alone when the path is unchanged", async () => {
    await updateBookmark("b1", "Renamed", []);

    expect(mockedCallBackend.mock.calls.some(([command]) => command === "delete_bookmark")).toBe(false);
    expect(bookmarkStore.bookmarks).toHaveLength(2);
  });

  it("keeps the old rows and reports failure when the write fails", async () => {
    mockedCallBackend.mockRejectedValueOnce(new Error("disk full"));

    await expect(updateBookmark("b1", "Renamed", [], "/new.md")).resolves.toBe(false);
    expect(bookmarkStore.bookmarks.map((b) => ({ id: b.id, path: b.path, title: b.title }))).toEqual([
      { id: "b1", path: "/old.md", title: "A" },
      { id: "b2", path: "/new.md", title: "A" },
    ]);
  });
});

describe("bookmark load and rollback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bookmarkStore.isLoaded = false;
  });

  it("keeps existing bookmarks loaded when a load fails and allows retry", async () => {
    bookmarkStore.bookmarks = [makeBookmark({ id: "b1" })];
    mockedCallBackend.mockRejectedValueOnce(new Error("database locked"));

    await expect(loadBookmarks()).resolves.toBe(false);
    expect(bookmarkStore.bookmarks.map((b) => b.id)).toEqual(["b1"]);
    expect(bookmarkStore.isLoaded).toBe(false);
  });

  it("removes an optimistic add when the write fails", async () => {
    bookmarkStore.bookmarks = [];
    mockedCallBackend.mockRejectedValueOnce(new Error("disk full"));

    const result = await addBookmark("/a.md", "A");
    expect(result.isNew).toBe(false);
    expect(bookmarkStore.bookmarks).toEqual([]);
  });

  it("restores a deleted bookmark in place when the backend delete fails", async () => {
    bookmarkStore.bookmarks = [makeBookmark({ id: "b1", path: "/a.md" }), makeBookmark({ id: "b2", path: "/b.md" })];
    mockedCallBackend.mockRejectedValueOnce(new Error("database locked"));

    await deleteBookmark("b1");
    expect(bookmarkStore.bookmarks.map((b) => b.id)).toEqual(["b1", "b2"]);
  });
});

describe("pruneBookmarksUnder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bookmarkStore.bookmarks = [
      makeBookmark({ id: "b1", path: "/docs" }),
      makeBookmark({ id: "b2", path: "/docs/a.md" }),
      makeBookmark({ id: "b3", path: "/docs-old/b.md" }),
      makeBookmark({ id: "b4", path: "/other.md" }),
    ];
  });

  it("removes the deleted folder and its children, but not a sibling with the same prefix", async () => {
    await pruneBookmarksUnder("/docs");

    expect(bookmarkStore.bookmarks.map((b) => b.id)).toEqual(["b3", "b4"]);
    const deletedCalls = mockedCallBackend.mock.calls.filter(([command]) => command === "delete_bookmark");
    expect(deletedCalls.map((call) => call[1])).toEqual([{ id: "b1" }, { id: "b2" }]);
  });
});

describe("retargetBookmarksUnder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bookmarkStore.bookmarks = [
      makeBookmark({ id: "b1", path: "/docs", title: "docs" }),
      makeBookmark({ id: "b2", path: "/docs/a.md", title: "A" }),
      makeBookmark({ id: "b3", path: "/docs-old/b.md", title: "B" }),
      makeBookmark({ id: "b4", path: "/other.md", title: "Other" }),
    ];
  });

  it("rewrites the folder and its children without touching a sibling prefix", async () => {
    await retargetBookmarksUnder("/docs", "/archive");

    expect(bookmarkStore.bookmarks.map(({ id, path, title }) => ({ id, path, title }))).toEqual([
      { id: "b1", path: "/archive", title: "archive" },
      { id: "b2", path: "/archive/a.md", title: "A" },
      { id: "b3", path: "/docs-old/b.md", title: "B" },
      { id: "b4", path: "/other.md", title: "Other" },
    ]);
  });
});
