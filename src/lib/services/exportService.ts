import { homeDir, join } from "@tauri-apps/api/path";
import { save } from "@tauri-apps/plugin-dialog";
import { type MessageKey, translate } from "$lib/i18n";
import type { EditorTab } from "$lib/stores/editorTypes";
import { appContext } from "$lib/stores/state.svelte";
import { showToast } from "$lib/stores/toastStore.svelte";
import { callBackend } from "$lib/utils/backend";
import { CONFIG } from "$lib/utils/config";
import { AppError } from "$lib/utils/errorHandling";
import { exportFileName, exportTitle } from "$lib/utils/fileValidation";
import { logger } from "$lib/utils/logger";
import { renderMarkdown } from "$lib/utils/markdownRust";
import { buildExportHtml } from "./exportTemplates";

const DOCUMENT_FILTER_KEYS: Record<"docx" | "epub" | "tex" | "mdz", MessageKey> = {
  docx: "export.docxFilter",
  epub: "export.epubFilter",
  tex: "export.texFilter",
  mdz: "export.mdzFilter",
};

type ScreenshotModule = typeof import("modern-screenshot");

let screenshotPromise: Promise<ScreenshotModule> | null = null;

/** Loads the capture library only when an image export actually starts. */
function loadScreenshot(): Promise<ScreenshotModule> {
  if (!screenshotPromise) {
    screenshotPromise = import("modern-screenshot").catch((err) => {
      screenshotPromise = null;
      throw err;
    });
  }
  return screenshotPromise;
}

/** Save dialogs start in the user's home directory, falling back to a bare file name. */
async function exportDefaultPath(fileName: string): Promise<string> {
  try {
    return await join(await homeDir(), fileName);
  } catch {
    return fileName;
  }
}

export class ExportService {
  private getActiveTab() {
    const tabId = appContext.app.activeTabId;
    if (!tabId) return null;
    return appContext.editor.tabs.find((t) => t.id === tabId) || null;
  }

  private getExportContainer(): HTMLElement {
    let container = document.getElementById("export-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "export-container";
      container.className = "prose preview-root";
      container.setAttribute("aria-hidden", "true");
      document.body.appendChild(container);
    }
    return container;
  }

  private async prepareExportContent(tab: EditorTab): Promise<HTMLElement | null> {
    const container = this.getExportContainer();

    try {
      const result = await renderMarkdown(tab.content, appContext.settings.markdownFlavor === "gfm", tab.path);
      if (result.failed) throw new Error(translate("export.failedRender"));
      container.innerHTML = result.html;
    } catch (err) {
      AppError.handle("Export:HTML", err, {
        showToast: true,
        userMessage: translate("export.failedRender"),
      });
      return null;
    }

    await new Promise((resolve) => setTimeout(resolve, CONFIG.UI_TIMING.EXPORT_RENDER_WAIT_MS));

    return container;
  }

  private clearExportContent() {
    const container = document.getElementById("export-container");
    if (container) container.innerHTML = "";
  }

  private getComputedCssVariables(): string {
    const styles = getComputedStyle(document.documentElement);
    let cssVars = ":root {\n";
    for (let i = 0; i < styles.length; i++) {
      const prop = styles[i];
      if (prop.startsWith("--")) {
        cssVars += `    ${prop}: ${styles.getPropertyValue(prop)};\n`;
      }
    }
    cssVars += "}";
    return cssVars;
  }

  async exportToHtml() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await save({
        defaultPath: await exportDefaultPath(exportFileName(tab.title, tab.path, "html")),
        filters: [{ name: translate("export.htmlFilter"), extensions: ["html"] }],
      });

      if (!path) return;

      // Exported HTML is opened outside the app, where asset URLs do not resolve.
      const result = await renderMarkdown(tab.content, appContext.settings.markdownFlavor === "gfm", tab.path, false);
      if (result.failed) throw new Error(translate("export.failedRender"));

      const baseVars = this.getComputedCssVariables();
      const html = buildExportHtml(
        tab.title,
        result.html,
        appContext.settings.theme,
        appContext.settings.previewFontFamily,
        baseVars,
      );

      await callBackend("write_text_file", { path, content: html }, "File:Write", { path: tab?.path });
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportHtmlFailed", { error: String(err) });
      showToast("error", translate("export.failedSaveHtml"));
    }
  }

  async exportToPdf() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await save({
        defaultPath: await exportDefaultPath(exportFileName(tab.title, tab.path, "pdf")),
        filters: [{ name: translate("export.pdfFilter"), extensions: ["pdf"] }],
      });

      if (!path) return;

      showToast("info", translate("export.generatingPdf"));

      await callBackend("export_to_pdf", { path, content: tab.content }, "Export:PDF", { path: tab?.path });
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportPdfFailed", { error: String(err) });
      showToast("error", translate("export.failedGeneratePdf"));
    }
  }

  private async saveDocumentPath(tab: EditorTab, extension: "docx" | "epub" | "tex" | "mdz"): Promise<string | null> {
    return save({
      defaultPath: await exportDefaultPath(exportFileName(tab.title, tab.path, extension)),
      filters: [{ name: translate(DOCUMENT_FILTER_KEYS[extension]), extensions: [extension] }],
    });
  }

  async exportToDocx() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await this.saveDocumentPath(tab, "docx");
      if (!path) return;

      showToast("info", translate("export.generatingDocument"));
      await callBackend("export_to_docx", { path, content: tab.content }, "Export:Document", { path: tab.path });
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportDocxFailed", { error: String(err) });
      showToast("error", translate("export.failedGenerateDocument"));
    }
  }

  async exportToEpub() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await this.saveDocumentPath(tab, "epub");
      if (!path) return;

      showToast("info", translate("export.generatingDocument"));
      await callBackend(
        "export_to_epub",
        {
          path,
          content: tab.content,
          title: exportTitle(tab.title, tab.path),
          flavor: appContext.settings.markdownFlavor,
        },
        "Export:Document",
        { path: tab.path },
      );
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportEpubFailed", { error: String(err) });
      showToast("error", translate("export.failedGenerateDocument"));
    }
  }

  async exportToMdz() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await this.saveDocumentPath(tab, "mdz");
      if (!path) return;

      showToast("info", translate("export.generatingDocument"));
      const result = await callBackend(
        "export_to_mdz",
        {
          path,
          content: tab.content,
          title: exportTitle(tab.title, tab.path),
          sourcePath: tab.path ?? null,
          flavor: appContext.settings.markdownFlavor,
        },
        "Export:Document",
        { path: tab.path },
      );
      showToast("success", translate("export.exportedTo", { path }));
      if (result.skipped.length > 0) {
        showToast("warning", translate("export.mdzSkippedAssets", { count: result.skipped.length }));
      }
      if (result.outside.length > 0) {
        showToast("warning", translate("export.mdzOutsideAssets", { count: result.outside.length }));
      }
    } catch (err) {
      logger.file.warn("ExportMdzFailed", { error: String(err) });
      showToast("error", translate("export.failedGenerateMdz"));
    }
  }

  async exportToLatex() {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    try {
      const path = await this.saveDocumentPath(tab, "tex");
      if (!path) return;

      showToast("info", translate("export.generatingDocument"));
      await callBackend(
        "export_to_latex",
        { path, content: tab.content, flavor: appContext.settings.markdownFlavor },
        "Export:Document",
        { path: tab.path },
      );
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportLatexFailed", { error: String(err) });
      showToast("error", translate("export.failedGenerateDocument"));
    }
  }

  async exportToImage(format: "png" | "webp" | "svg") {
    const tab = this.getActiveTab();
    if (!tab) {
      showToast("error", translate("export.noActiveTab"));
      return;
    }

    const container = await this.prepareExportContent(tab);
    if (!container) return;

    try {
      const path = await save({
        defaultPath: await exportDefaultPath(exportFileName(tab.title, tab.path, format)),
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      });

      if (!path) return;

      const { domToPng, domToSvg, domToWebp } = await loadScreenshot();
      showToast("info", translate("export.generatingImage"));

      const computedStyle = getComputedStyle(document.documentElement);
      const bgColor = computedStyle.getPropertyValue("--surface-1").trim() || "#ffffff";

      const targetWidth = 1200;
      // A zero-width container (hidden pane, empty document) would make this
      // Infinity and fail the capture with nothing drawn.
      const scale = container.scrollWidth > 0 ? targetWidth / container.scrollWidth : 1;

      const options = {
        backgroundColor: bgColor,
        scale,
        style: {
          position: "static",
          left: "auto",
          top: "auto",
          margin: "0",
          transform: "none",
        },
      };

      let dataUrl = "";
      if (format === "png") {
        dataUrl = await domToPng(container, options);
      } else if (format === "webp") {
        dataUrl = await domToWebp(container, options);
      } else if (format === "svg") {
        dataUrl = await domToSvg(container, options);
      }

      if (format === "svg") {
        const svgContent = decodeURIComponent(dataUrl.split(",")[1]);
        await callBackend("write_text_file", { path, content: svgContent }, "File:Write", { path: tab?.path });
      } else {
        const base64Data = dataUrl.split(",")[1];
        const binaryString = atob(base64Data);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        await callBackend("write_binary_file", { path, content: bytes }, "File:Write", { path: tab?.path });
      }
      showToast("success", translate("export.exportedTo", { path }));
    } catch (err) {
      logger.file.warn("ExportImageFailed", { error: String(err) });
      showToast("error", translate("export.failedSaveFormat", { format: format.toUpperCase() }));
    } finally {
      this.clearExportContent();
    }
  }
}

export const exportService = new ExportService();
