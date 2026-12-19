import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  callBackend: vi.fn(),
  renderMarkdown: vi.fn(),
  showToast: vi.fn(),
  appContext: {
    settings: {
      markdownFlavor: "gfm",
      theme: "dark",
      previewFontFamily: "sans-serif",
    },
    editor: {
      tabs: [] as Array<Record<string, unknown>>,
    },
    app: {
      activeTabId: "t1",
    },
  },
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({ save: mocks.save }));
vi.mock("@tauri-apps/api/path", () => ({
  homeDir: vi.fn(async () => "/home/user"),
  join: vi.fn(async (base: string, name: string) => `${base}/${name}`),
}));
vi.mock("$lib/i18n", () => ({ translate: (key: string) => key }));
vi.mock("$lib/stores/state.svelte", () => ({ appContext: mocks.appContext }));
vi.mock("$lib/stores/toastStore.svelte", () => ({ showToast: mocks.showToast }));
vi.mock("$lib/utils/backend", () => ({ callBackend: mocks.callBackend }));
vi.mock("$lib/utils/config", () => ({ CONFIG: { UI_TIMING: { EXPORT_RENDER_WAIT_MS: 0 } } }));
vi.mock("$lib/utils/errorHandling", () => ({ AppError: { handle: vi.fn() } }));
vi.mock("$lib/utils/logger", () => ({
  logger: { file: { warn: vi.fn(), debug: vi.fn() } },
}));
vi.mock("$lib/utils/markdownRust", () => ({ renderMarkdown: mocks.renderMarkdown }));

import { exportService } from "./exportService";

function tab(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "t1",
    title: "notes.md",
    path: "/docs/notes.md",
    content: "# Notes",
    ...overrides,
  };
}

describe("ExportService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.appContext.editor.tabs = [tab()];
    mocks.appContext.app.activeTabId = "t1";
    mocks.renderMarkdown.mockResolvedValue({ html: "<p>ok</p>", headings: [] });
  });

  it("derives the EPUB title and default path from a document title with dots", async () => {
    mocks.appContext.editor.tabs = [tab({ title: "1. Intro" })];
    mocks.save.mockResolvedValue("/tmp/out.epub");
    mocks.callBackend.mockResolvedValue(undefined);

    await exportService.exportToEpub();

    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: "/home/user/1. Intro.epub" }));
    expect(mocks.callBackend).toHaveBeenCalledWith(
      "export_to_epub",
      expect.objectContaining({ title: "1. Intro" }),
      "Export:Document",
      { path: "/docs/notes.md" },
    );
  });

  it("aborts HTML export when the render failed", async () => {
    mocks.save.mockResolvedValue("/tmp/out.html");
    mocks.renderMarkdown.mockResolvedValue({ html: "<div>error</div>", headings: [], failed: true });

    await exportService.exportToHtml();

    expect(mocks.callBackend).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith("error", "export.failedSaveHtml");
  });

  it("derives the MDZip filename and passes the source path and flavor", async () => {
    mocks.appContext.editor.tabs = [tab({ title: "1. Intro" })];
    mocks.save.mockResolvedValue("/tmp/out.mdz");
    mocks.callBackend.mockResolvedValue({ assets: 1, skipped: [], outside: [] });

    await exportService.exportToMdz();

    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        defaultPath: "/home/user/1. Intro.mdz",
        filters: [{ name: "export.mdzFilter", extensions: ["mdz"] }],
      }),
    );
    expect(mocks.callBackend).toHaveBeenCalledWith(
      "export_to_mdz",
      expect.objectContaining({
        path: "/tmp/out.mdz",
        content: "# Notes",
        title: "1. Intro",
        sourcePath: "/docs/notes.md",
        flavor: "gfm",
      }),
      "Export:Document",
      { path: "/docs/notes.md" },
    );
  });

  it("warns when MDZip export skipped images", async () => {
    mocks.save.mockResolvedValue("/tmp/out.mdz");
    mocks.callBackend.mockResolvedValue({ assets: 1, skipped: ["missing.png", "gone.png"], outside: [] });

    await exportService.exportToMdz();

    expect(mocks.showToast).toHaveBeenCalledWith("warning", "export.mdzSkippedAssets");
  });

  it("warns when MDZip export includes images from outside the document folder", async () => {
    mocks.save.mockResolvedValue("/tmp/out.mdz");
    mocks.callBackend.mockResolvedValue({ assets: 1, skipped: [], outside: ["/shared/photo.png"] });

    await exportService.exportToMdz();

    expect(mocks.showToast).toHaveBeenCalledWith("warning", "export.mdzOutsideAssets");
  });

  it("does not open the save dialog for an image when the render failed", async () => {
    mocks.renderMarkdown.mockResolvedValue({ html: "<div>error</div>", headings: [], failed: true });

    await exportService.exportToImage("png");

    expect(mocks.save).not.toHaveBeenCalled();
  });
});
