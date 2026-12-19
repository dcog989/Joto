import { openDialog } from "$lib/commands/dialog";
import { translate } from "$lib/i18n";
import { showToast } from "$lib/stores/toastStore.svelte";
import { callBackend } from "./backend";
import { AppError } from "./errorHandling";
import { getFilename } from "./fileValidation";
import { logger } from "./logger";
import { dirname, normalizePath } from "./path";

const MDZ_EXTENSION = ".mdz";
const FALLBACK_FOLDER_NAME = "archive";

export function isMdzPath(path: string): boolean {
  return normalizePath(path).toLowerCase().endsWith(MDZ_EXTENSION);
}

export function importFolderName(archivePath: string): string {
  const stem = getFilename(archivePath)
    .replace(/\.mdz$/i, "")
    .trim();
  const sanitized = stem
    .replace(/[\\/:*?"<>|]/g, "_")
    .replace(/^\.+|\.+$/g, "")
    .trim();
  return sanitized || FALLBACK_FOLDER_NAME;
}

export function importDestination(parent: string, archivePath: string): string {
  const normalizedParent = normalizePath(parent).replace(/\/+$/, "");
  return `${normalizedParent}/${importFolderName(archivePath)}`;
}

/**
 * Import an `.mdz` into a new subfolder of a folder the user chooses, then
 * return the extracted entry-point path for the caller to open as a normal tab.
 */
export async function chooseAndImportMdz(archivePath?: string): Promise<string | null> {
  try {
    let source = archivePath;
    if (!source) {
      const selected = await openDialog({
        filters: [{ name: translate("fileOps.mdzFilter"), extensions: ["mdz"] }],
      });
      if (!selected || typeof selected !== "string") return null;
      source = selected;
    }

    const normalizedSource = normalizePath(source);
    const parent = await openDialog({
      title: translate("fileOps.importMdzFolderTitle"),
      directory: true,
      defaultPath: dirname(normalizedSource),
    });
    if (!parent) return null;

    const destination = importDestination(parent, normalizedSource);
    const result = await callBackend("import_mdz", { path: source, destination }, "File:Import");
    showToast("success", translate("fileOps.importedMdz", { path: destination }));
    logger.file.debug("ImportedMDZip", { path: normalizedSource, destination, files: result.files });
    return result.entry_path;
  } catch (err) {
    logger.file.warn("ImportMDZipFailed", { error: String(err) });
    AppError.handle("File:Import", err, { showToast: true });
    return null;
  }
}
