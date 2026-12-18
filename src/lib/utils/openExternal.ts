import { invoke } from "@tauri-apps/api/core";
import { translate } from "$lib/i18n";
import { AppError } from "./errorHandling";

/**
 * Open a URL in the user's browser.
 *
 * Goes through the backend rather than the opener plugin: on Linux only the GTK
 * launch path hands the browser an activation token, without which the desktop
 * opens it unfocused.
 */
export async function openExternalUrl(url: string): Promise<void> {
  try {
    await invoke("open_external_url", { url });
  } catch (err) {
    AppError.handle("UI:ExternalLink", err, {
      userMessage: translate("error.failedToOpenLink"),
    });
  }
}
