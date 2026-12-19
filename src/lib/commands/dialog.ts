import { translate } from "$lib/i18n";
import { callBackend } from "$lib/utils/backend";

export interface DialogFilter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  title?: string;
  filters?: DialogFilter[];
  directory?: boolean;
  defaultPath?: string | null;
}

/**
 * Open a file or folder picker parented to the app window.
 *
 * The dialog plugin's `open` does not parent the window on Linux, so the
 * portal dialog is titled after the portal process.
 */
export async function openDialog(options: OpenDialogOptions = {}): Promise<string | null> {
  return callBackend(
    "open_dialog",
    {
      title: options.title ?? translate("command.openFile"),
      filters: options.filters,
      directory: options.directory ?? false,
      defaultPath: options.defaultPath ?? null,
    },
    "File:OpenDialog",
    undefined,
    { ignore: true },
  );
}
