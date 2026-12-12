/**
 * Emoji shortcodes and keywords, loaded on first use. The dataset is 1,900
 * entries and building its search index costs enough to show up in first paint,
 * so neither the picker nor the editor autocomplete may import it eagerly.
 */
export interface EmojiEntry {
  char: string;
  shortcode: string;
  keywords: string[];
}

const MAX_AUTOCOMPLETE_RESULTS = 20;

let entries: EmojiEntry[] | null = null;
let haystacks: { entry: EmojiEntry; haystack: string }[] | null = null;
let loadPromise: Promise<void> | null = null;

/** Indexes `emojilib` once; safe to call from several call sites. */
export function loadEmojiData(): Promise<void> {
  loadPromise ??= import("emojilib").then(({ default: raw }) => {
    const emoji: EmojiEntry[] = Object.entries(raw).map(([char, keywords]) => ({
      char,
      // The canonical shortcode is the first keyword; the rest are search terms.
      shortcode: keywords[0] ?? "",
      keywords,
    }));
    entries = emoji;
    haystacks = emoji.map((entry) => ({
      entry,
      haystack: entry.keywords.join(" ").toLowerCase(),
    }));
  });
  return loadPromise;
}

/** True once `loadEmojiData` has finished; the search helpers need it. */
export function emojiDataReady(): boolean {
  return entries !== null;
}

/** Case-insensitive substring search across emoji shortcodes and keywords. */
export function searchEmojis(query: string, limit?: number): EmojiEntry[] {
  if (!entries || !haystacks) return [];
  const max = limit ?? haystacks.length;
  const q = query.trim().toLowerCase();
  if (!q) return entries.slice(0, max);
  const results: EmojiEntry[] = [];
  for (const match of findMatches(query)) {
    results.push(match.entry);
    if (results.length >= max) break;
  }
  return results;
}

/** Candidate list for the editor `:shortcode:` autocomplete, best match first. */
export function autocompleteEmojis(query: string): EmojiEntry[] {
  if (!entries || !haystacks) return [];
  const q = query.trim().toLowerCase();
  if (!q) return entries.slice(0, MAX_AUTOCOMPLETE_RESULTS);
  const scored = findMatches(query);
  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, MAX_AUTOCOMPLETE_RESULTS).map((s) => s.entry);
}

/** All emoji whose haystack contains the query, scored for ranking. */
function findMatches(query: string): { entry: EmojiEntry; score: number }[] {
  if (!haystacks) return [];
  const q = query.trim().toLowerCase();
  const matches: { entry: EmojiEntry; score: number }[] = [];
  for (const { entry, haystack } of haystacks) {
    if (haystack.includes(q)) {
      matches.push({ entry, score: scoreEntry(entry, q) });
    }
  }
  return matches;
}

function scoreEntry(entry: EmojiEntry, query: string): number {
  if (entry.shortcode === query) return 0;
  if (entry.shortcode.startsWith(query)) return 1;
  if (entry.keywords.includes(query)) return 2;
  if (entry.keywords.some((k) => k.startsWith(query))) return 3;
  return 4;
}
