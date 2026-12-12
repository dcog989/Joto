import { searchFileContents } from "$lib/commands/search";
import { settingsState } from "$lib/stores/settingsState.svelte";
import type { ContentMatch } from "$lib/types/api";
import { treeSearchScope } from "$lib/utils/searchScope";

export const contentSearchStore = $state({
  matches: [] as ContentMatch[],
  truncated: false,
  loading: false,
});

// The tree walk runs on the backend, so a slow scan can finish after the query
// that started it has already been replaced; only the newest one may write.
let generation = 0;

/**
 * Scans the files under `root` for `query` and replaces the store contents.
 * An empty query or root clears the results without a backend call.
 */
export async function runContentSearch(root: string, query: string, markdownOnly: boolean): Promise<void> {
  const current = ++generation;
  const trimmed = query.trim();
  if (!root || !trimmed) {
    contentSearchStore.matches = [];
    contentSearchStore.truncated = false;
    contentSearchStore.loading = false;
    return;
  }

  contentSearchStore.loading = true;
  try {
    // shortcut: a superseded scan keeps running to completion; the debounce
    // makes overlapping full scans rare, revisit if a huge root shows in the IO.
    const scope = treeSearchScope(settingsState.fileTreeShowHidden);
    const result = await searchFileContents(root, trimmed, markdownOnly, scope);
    if (current !== generation) return;
    contentSearchStore.matches = result.matches;
    contentSearchStore.truncated = result.truncated;
  } catch {
    if (current !== generation) return;
    contentSearchStore.matches = [];
    contentSearchStore.truncated = false;
  } finally {
    if (current === generation) {
      contentSearchStore.loading = false;
    }
  }
}
