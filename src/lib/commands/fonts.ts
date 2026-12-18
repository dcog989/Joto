import { translate } from "$lib/i18n";
import { callBackend } from "$lib/utils/backend";

/** Installed font families, for the settings font picker; null when the scan failed. */
export async function listFontFamilies(): Promise<string[] | null> {
  return callBackend("list_font_families", {}, "Font:List", undefined, {
    report: true,
    msg: translate("settings.failedLoadFonts"),
  });
}
