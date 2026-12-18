import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorTab } from "$lib/stores/editorStore.svelte";
import type { FileEntry } from "$lib/types/api";

vi.mock("$lib/i18n", () => ({
  translate: (key: string) => key,
}));

vi.mock("$lib/utils/fileSystem", () => ({
  openFile: vi.fn(),
  renameFile: vi.fn(),
  requestCloseTab: vi.fn(),
}));

vi.mock("$lib/utils/fileIO", () => ({
  createDirOnDisk: vi.fn(),
  createFileOnDisk: vi.fn(),
  renameFileOnDisk: vi.fn(),
  trashFileOnDisk: vi.fn(),
}));

vi.mock("$lib/services/fileWatcher", () => ({
  fileWatcher: { unwatch: vi.fn(), watch: vi.fn(), renew: vi.fn() },
}));

vi.mock("$lib/services/fileMetadata", () => ({
  invalidateMetadataCache: vi.fn(),
}));

vi.mock("$lib/stores/dialogStore.svelte", () => ({
  confirmDialog: vi.fn(),
  promptDialog: vi.fn(),
}));

vi.mock("$lib/stores/editorStore.svelte", () => ({
  updateTabFields: vi.fn(),
}));

vi.mock("$lib/stores/fileTreeStore.svelte", () => ({
  dirname: (path: string) => path.split("/").slice(0, -1).join("/"),
  forgetSubtree: vi.fn(),
  refreshDirectoryIfInTree: vi.fn(),
}));

vi.mock("$lib/stores/bookmarkStore.svelte", () => ({
  pruneBookmarksUnder: vi.fn(),
  retargetBookmarksUnder: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("$lib/stores/fileHistoryStore.svelte", () => ({
  pruneFileHistoryUnder: vi.fn(),
  retargetFileHistoryUnder: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("$lib/stores/toastStore.svelte", () => ({
  showToast: vi.fn(),
}));

vi.mock("$lib/stores/state.svelte", () => ({
  appContext: {
    editor: { tabs: [] },
    settings: { confirmationSuppressed: false },
  },
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  revealItemInDir: vi.fn(),
}));

import { invalidateMetadataCache } from "$lib/services/fileMetadata";
import { pruneBookmarksUnder, retargetBookmarksUnder } from "$lib/stores/bookmarkStore.svelte";
import { confirmDialog, promptDialog } from "$lib/stores/dialogStore.svelte";
import { pruneFileHistoryUnder, retargetFileHistoryUnder } from "$lib/stores/fileHistoryStore.svelte";
import { forgetSubtree, refreshDirectoryIfInTree } from "$lib/stores/fileTreeStore.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { createFileOnDisk, renameFileOnDisk, trashFileOnDisk } from "$lib/utils/fileIO";
import { requestCloseTab } from "$lib/utils/fileSystem";
import { FileTreeContextMenuLogic, moveEntry } from "./fileTreeContextMenuLogic.svelte";

const fileEntry: FileEntry = {
  name: "a.md",
  path: "/root/a.md",
  is_dir: false,
  size: 1,
  modified: null,
};

function tab(overrides: Partial<EditorTab> = {}): EditorTab {
  return {
    id: "t1",
    title: "a.md",
    content: "unsaved",
    lastSavedHash: "",
    isDirty: true,
    path: "/root/a.md",
    sizeBytes: 1,
    wordCount: 1,
    lineCount: 1,
    widestColumn: 0,
    cursor: { anchor: 0, head: 0 },
    lineEnding: "LF",
    encoding: "UTF-8",
    hasBom: false,
    ...overrides,
  };
}

function makeLogic(onClose = vi.fn(), entry: FileEntry = fileEntry) {
  return new FileTreeContextMenuLogic("/root", entry, onClose);
}

describe("FileTreeContextMenuLogic.handleDelete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appContext.settings.confirmationSuppressed = false;
    appContext.editor.tabs = [tab()];
    vi.mocked(confirmDialog).mockResolvedValue("discard");
    vi.mocked(requestCloseTab).mockReset();
    vi.mocked(trashFileOnDisk).mockResolvedValue(true);
  });

  it("does not trash the file when closing the dirty tab is cancelled", async () => {
    const onClose = vi.fn();

    await makeLogic(onClose).handleDelete();

    expect(requestCloseTab).toHaveBeenCalledWith("t1", true);
    expect(trashFileOnDisk).not.toHaveBeenCalled();
    expect(forgetSubtree).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the tabs before trashing, then prunes their bookmarks and history", async () => {
    vi.mocked(requestCloseTab).mockImplementation(async () => {
      appContext.editor.tabs = [];
    });

    await makeLogic().handleDelete();

    expect(trashFileOnDisk).toHaveBeenCalledWith("/root/a.md");
    expect(vi.mocked(requestCloseTab).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(trashFileOnDisk).mock.invocationCallOrder[0],
    );
    expect(forgetSubtree).toHaveBeenCalledWith("/root/a.md");
    expect(pruneBookmarksUnder).toHaveBeenCalledWith("/root/a.md");
    expect(pruneFileHistoryUnder).toHaveBeenCalledWith("/root/a.md");
  });

  it("keeps the remaining tabs open when one close prompt is cancelled", async () => {
    const onClose = vi.fn();
    const folderEntry: FileEntry = { ...fileEntry, name: "root", path: "/root", is_dir: true, size: 0 };
    appContext.editor.tabs = [
      tab({ id: "t1", path: "/root/a.md", isDirty: true }),
      tab({ id: "t2", path: "/root/b.md", isDirty: false }),
    ];
    vi.mocked(requestCloseTab).mockImplementation(async (id) => {
      if (id === "t2") {
        appContext.editor.tabs = appContext.editor.tabs.filter((t) => t.id !== "t2");
      }
    });

    await makeLogic(onClose, folderEntry).handleDelete();

    expect(requestCloseTab).toHaveBeenCalledTimes(1);
    expect(requestCloseTab).toHaveBeenCalledWith("t1", true);
    expect(appContext.editor.tabs.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(trashFileOnDisk).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("FileTreeContextMenuLogic prompt handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appContext.editor.tabs = [];
  });

  it("closes the menu when the new-file prompt is cancelled", async () => {
    const onClose = vi.fn();
    vi.mocked(promptDialog).mockResolvedValueOnce(null);

    await makeLogic(onClose).handleNewFile();

    expect(createFileOnDisk).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes the menu when the new-folder name is invalid", async () => {
    const onClose = vi.fn();
    vi.mocked(promptDialog).mockResolvedValueOnce("bad/name");

    await makeLogic(onClose).handleNewFolder();

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("moveEntry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(renameFileOnDisk).mockResolvedValue(true);
    appContext.editor.tabs = [
      tab({ id: "t1", path: "/root/docs/a.md" }),
      tab({ id: "t2", path: "/root/docs-old/b.md" }),
    ];
  });

  it("retargets tabs, bookmarks, history and metadata for the moved subtree only", async () => {
    await moveEntry("/root/docs", "/root/archive/docs");

    expect(renameFileOnDisk).toHaveBeenCalledWith("/root/docs", "/root/archive/docs");
    expect(retargetBookmarksUnder).toHaveBeenCalledWith("/root/docs", "/root/archive/docs");
    expect(retargetFileHistoryUnder).toHaveBeenCalledWith("/root/docs", "/root/archive/docs");
    expect(invalidateMetadataCache).toHaveBeenCalledWith("/root/docs");
    expect(invalidateMetadataCache).toHaveBeenCalledWith("/root/archive/docs");
    expect(forgetSubtree).toHaveBeenCalledWith("/root/docs");
    expect(refreshDirectoryIfInTree).toHaveBeenCalledWith("/root");
    expect(refreshDirectoryIfInTree).toHaveBeenCalledWith("/root/archive");
  });
});
