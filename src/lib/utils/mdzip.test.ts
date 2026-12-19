import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  openDialog: vi.fn(),
  callBackend: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock("$lib/commands/dialog", () => ({ openDialog: mocks.openDialog }));
vi.mock("$lib/i18n", () => ({ translate: (key: string) => key }));
vi.mock("$lib/stores/toastStore.svelte", () => ({ showToast: mocks.showToast }));
vi.mock("$lib/utils/backend", () => ({ callBackend: mocks.callBackend }));
vi.mock("$lib/utils/logger", () => ({
  logger: { file: { warn: vi.fn(), debug: vi.fn() } },
}));

import { chooseAndImportMdz, importDestination, isMdzPath } from "./mdzip";

describe("mdzip helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("detects mdz paths case-insensitively", () => {
    expect(isMdzPath("/tmp/guide.mdz")).toBe(true);
    expect(isMdzPath("C:\\tmp\\guide.MDZ")).toBe(true);
    expect(isMdzPath("/tmp/guide.md")).toBe(false);
  });

  it("derives an import folder from the archive name", () => {
    expect(importDestination("/home/user/Downloads/", "/home/user/Downloads/Guide.mdz")).toBe(
      "/home/user/Downloads/Guide",
    );
    expect(importDestination("/tmp", "/tmp/.mdz")).toBe("/tmp/archive");
    expect(importDestination("/tmp", "/tmp/My:Guide.mdz")).toBe("/tmp/My_Guide");
  });

  it("imports an archive into a child folder of the chosen parent", async () => {
    mocks.openDialog.mockResolvedValue("/home/user/Projects");
    mocks.callBackend.mockResolvedValue({ entry_path: "/home/user/Projects/guide/index.md", files: 3 });

    const entry = await chooseAndImportMdz("/tmp/guide.mdz");

    expect(mocks.openDialog).toHaveBeenCalledWith(
      expect.objectContaining({ directory: true, defaultPath: "/tmp", title: "fileOps.importMdzFolderTitle" }),
    );
    expect(mocks.callBackend).toHaveBeenCalledWith(
      "import_mdz",
      { path: "/tmp/guide.mdz", destination: "/home/user/Projects/guide" },
      "File:Import",
    );
    expect(mocks.showToast).toHaveBeenCalledWith("success", "fileOps.importedMdz");
    expect(entry).toBe("/home/user/Projects/guide/index.md");
  });

  it("asks for the archive when no path was given", async () => {
    mocks.openDialog.mockResolvedValueOnce("/home/user/Downloads/notes.mdz").mockResolvedValueOnce("/home/user/out");
    mocks.callBackend.mockResolvedValue({ entry_path: "/home/user/out/notes/index.md", files: 1 });

    const entry = await chooseAndImportMdz();

    expect(mocks.openDialog).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ filters: [{ name: "fileOps.mdzFilter", extensions: ["mdz"] }] }),
    );
    expect(mocks.openDialog).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ directory: true, defaultPath: "/home/user/Downloads" }),
    );
    expect(mocks.callBackend).toHaveBeenCalledWith(
      "import_mdz",
      { path: "/home/user/Downloads/notes.mdz", destination: "/home/user/out/notes" },
      "File:Import",
    );
    expect(entry).toBe("/home/user/out/notes/index.md");
  });

  it("stops without calling the backend when the folder picker is cancelled", async () => {
    mocks.openDialog.mockResolvedValue(null);

    const entry = await chooseAndImportMdz("/tmp/guide.mdz");

    expect(entry).toBeNull();
    expect(mocks.callBackend).not.toHaveBeenCalled();
  });
});
