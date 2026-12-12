import { I18n } from "@sveltekit-i18n/base";
import stores from "@sveltekit-i18n/extension-stores";
import parser from "@sveltekit-i18n/parser-icu";
import { en } from "./messages/en";

export type MessageKey = DeepKey<typeof en>;

// English only. RTL layouts are untested: adding an RTL locale means auditing
// every physical left/right offset before it can ship, so this stays a known gap.
export const SUPPORTED_LOCALES = ["en"] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

// Sentinel value for the locale setting: follow the OS language on each start.
export const SYSTEM_LOCALE = "system";

type DeepKey<T, Prefix extends string = ""> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : T[K] extends object
      ? DeepKey<T[K], `${Prefix}${K}.`>
      : never;
}[keyof T & string];

const BASE_LOCALE = "en" as const;

/** Lazy catalogs for non-base locales; add one entry per message file. */
const LOCALE_LOADERS: Partial<Record<AppLocale, () => Promise<Record<string, unknown>>>> = {};

const i18n = new I18n({
  initLocale: BASE_LOCALE,
  fallbackLocale: BASE_LOCALE,
  // The base locale is seeded, so the fallback is always present and the first
  // frame never renders raw keys while a chunk is fetched.
  translations: {
    [BASE_LOCALE]: en,
  },
  parser: parser({ onReport: null }),
  // `as const` keeps the extension tuple, which is what types the store output.
  extensions: [stores] as const,
});

const { initialized, t } = i18n;

export { initialized, t };

const loaded = new Set<AppLocale>([BASE_LOCALE]);
const catalogLoads = new Map<AppLocale, Promise<void>>();

/** Imports and indexes a locale's catalog once; the base locale is seeded. */
function ensureCatalog(locale: AppLocale): Promise<void> {
  if (loaded.has(locale)) return Promise.resolve();
  const pending = catalogLoads.get(locale);
  if (pending) return pending;

  const load = LOCALE_LOADERS[locale];
  if (!load) return Promise.resolve();

  const promise = (async () => {
    i18n.addTranslations({ [locale]: await load() });
    loaded.add(locale);
  })().catch((error: unknown) => {
    catalogLoads.delete(locale);
    throw error;
  });

  catalogLoads.set(locale, promise);
  return promise;
}

/** Loads a locale's catalog if needed, then activates it. */
export async function loadLocale(locale: AppLocale): Promise<void> {
  await ensureCatalog(locale);
  await i18n.setLocale(locale);
}

function detectSystemLocale(): AppLocale {
  const detected = typeof navigator === "undefined" ? "" : (navigator.languages?.[0] ?? navigator.language);
  if (detected && SUPPORTED_LOCALES.includes(detected as AppLocale)) {
    return detected as AppLocale;
  }
  if (detected) {
    const base = detected.split("-")[0];
    if (SUPPORTED_LOCALES.includes(base as AppLocale)) {
      return base as AppLocale;
    }
  }
  return BASE_LOCALE;
}

export function resolveLocale(localeId: string): AppLocale {
  const base = localeId === SYSTEM_LOCALE ? "" : localeId.split("-")[0];
  return base && SUPPORTED_LOCALES.includes(base as AppLocale) ? (base as AppLocale) : detectSystemLocale();
}

export type TranslateValues = Record<string, string | number | boolean | Date | null | undefined>;

export function translate(key: MessageKey, values?: TranslateValues): string {
  return t.get()(key, values);
}
