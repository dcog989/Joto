import { translate } from "$lib/i18n";
import { callBackend } from "$lib/utils/backend";

/** Installed font families, for the settings font picker. */
export async function listFontFamilies(): Promise<string[]> {
  return (
    (await callBackend("list_font_families", {}, "Font:List", undefined, {
      report: true,
      msg: translate("settings.failedLoadFonts"),
    })) ?? []
  );
}
