import { SearchQuery, setSearchQuery } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { translate } from "$lib/i18n";
import { waitForTabContentLoad } from "$lib/services/tabLoadStateMachine";
import { updateContent, updateContentOnly } from "$lib/stores/editorStore.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { searchState } from "./searchState.svelte";

export { searchState };

export function getSearchQuery(): SearchQuery {
  if (searchState.useRegex && searchState.findText) {
    try {
      new RegExp(searchState.findText);
      searchState.regexError = null;
    } catch (e) {
      searchState.regexError = e instanceof Error ? e.message : translate("findReplace.invalidRegex");
      return new SearchQuery({
        search: "",
        caseSensitive: searchState.matchCase,
        wholeWord: searchState.matchWholeWord,
      });
    }
  } else {
    searchState.regexError = null;
  }

  return new SearchQuery({
    search: searchState.findText,
    caseSensitive: searchState.matchCase,
    regexp: searchState.useRegex,
    wholeWord: searchState.matchWholeWord,
    replace: searchState.replaceText,
  });
}

export function updateSearchEditor(view: EditorView | undefined) {
  if (!view) return;

  const query = getSearchQuery();

  view.dispatch({
    effects: setSearchQuery.of(query),
  });

  calculateSearchStats(view, query);
}

function calculateSearchStats(view: EditorView, query: SearchQuery) {
  if (!searchState.findText) {
    searchState.currentMatches = 0;
    searchState.currentIndex = 0;
    return;
  }

  let count = 0;
  let idx = 0;
  let found = false;

  const cursor = query.getCursor(view.state);
  const selection = view.state.selection.main;

  let item = cursor.next();
  while (!item.done) {
    if (!found) {
      if (item.value.from === selection.from && item.value.to === selection.to) {
        idx = count;
        found = true;
      } else if (selection.head >= item.value.from && selection.head <= item.value.to) {
        idx = count;
        found = true;
      } else if (selection.head < item.value.from) {
        idx = count;
        found = true;
      }
    }
    count++;
    item = cursor.next();
  }

  if (!found && count > 0) {
    idx = 0;
  }

  searchState.currentMatches = count;
  searchState.currentIndex = count > 0 ? idx : 0;
}

export function selectNearestMatch(view: EditorView | undefined) {
  if (!view || !searchState.findText) return;

  const query = getSearchQuery();
  const cursor = query.getCursor(view.state);
  const currentPos = view.state.selection.main.from;

  let firstMatch = null;
  let bestMatch = null;

  let item = cursor.next();
  while (!item.done) {
    if (!firstMatch) firstMatch = item.value;

    if (item.value.to >= currentPos) {
      bestMatch = item.value;
      break;
    }

    item = cursor.next();
  }

  const matchToSelect = bestMatch || firstMatch;

  if (matchToSelect) {
    view.dispatch({
      effects: setSearchQuery.of(query),
      selection: { anchor: matchToSelect.from, head: matchToSelect.to },
      scrollIntoView: true,
    });

    calculateSearchStats(view, query);
  } else {
    updateSearchEditor(view);
  }
}

export function clearSearch(view: EditorView | undefined) {
  if (!view) return;
  view.dispatch({
    effects: setSearchQuery.of(new SearchQuery({ search: "" })),
  });
  searchState.currentMatches = 0;
  searchState.currentIndex = 0;
  searchState.regexError = null;
}

/** Counts matches by walking the regex, without one object per match. */
export function countMatches(content: string, regex: RegExp): number {
  let count = 0;
  let match = regex.exec(content);
  while (match !== null) {
    count++;
    // A zero-length match ("^", "a*") must advance or exec loops forever.
    if (match[0] === "") regex.lastIndex++;
    match = regex.exec(content);
  }
  return count;
}

let allTabsGeneration = 0;

async function loadUnloadedTabs(): Promise<void> {
  const unloaded = appContext.editor.tabs.filter((tab) => tab.contentLoaded === false);
  if (unloaded.length === 0) return;
  await Promise.all(unloaded.map((tab) => waitForTabContentLoad(tab.id)));
}

export async function searchAllTabs(): Promise<void> {
  const generation = ++allTabsGeneration;
  const findText = searchState.findText;
  if (!findText) {
    searchState.allTabsResults.clear();
    return;
  }

  const matchCase = searchState.matchCase;
  const matchWholeWord = searchState.matchWholeWord;
  const useRegex = searchState.useRegex;
  const regex = buildSearchRegex();
  if (!regex) {
    searchState.allTabsResults.clear();
    return;
  }

  if (appContext.editor.tabs.some((tab) => tab.contentLoaded === false)) {
    await loadUnloadedTabs();
    if (generation !== allTabsGeneration) return;
    if (
      searchState.findText !== findText ||
      searchState.matchCase !== matchCase ||
      searchState.matchWholeWord !== matchWholeWord ||
      searchState.useRegex !== useRegex
    ) {
      return;
    }
  }

  searchState.allTabsResults.clear();
  appContext.editor.tabs.forEach((tab) => {
    const count = countMatches(tab.content, regex);
    if (count > 0) searchState.allTabsResults.set(tab.id, count);
  });
}

export async function replaceAllInTabs(): Promise<number> {
  const generation = ++allTabsGeneration;
  const findText = searchState.findText;
  const matchCase = searchState.matchCase;
  const matchWholeWord = searchState.matchWholeWord;
  const useRegex = searchState.useRegex;
  const replaceText = searchState.replaceText;
  const regex = buildSearchRegex();
  if (!regex) return 0;

  if (appContext.editor.tabs.some((tab) => tab.contentLoaded === false)) {
    await loadUnloadedTabs();
    if (generation !== allTabsGeneration) return 0;
    if (
      searchState.findText !== findText ||
      searchState.matchCase !== matchCase ||
      searchState.matchWholeWord !== matchWholeWord ||
      searchState.useRegex !== useRegex ||
      searchState.replaceText !== replaceText
    ) {
      return 0;
    }
  }

  let total = 0;

  appContext.editor.tabs.forEach((tab) => {
    const count = countMatches(tab.content, regex);
    if (count === 0) return;
    const newContent = tab.content.replace(regex, replaceText);
    updateContent(tab.id, newContent, newContent.split("\n").length);
    // Mounted editors only pick up store content when forceSync advances.
    updateContentOnly(tab.id, newContent, true);
    total += count;
  });

  await searchAllTabs();
  return total;
}

export function buildSearchRegex(): RegExp | null {
  try {
    let pattern = searchState.findText;
    if (!searchState.useRegex) {
      pattern = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    if (searchState.matchWholeWord) {
      pattern = `\\b(?:${pattern})\\b`;
    }

    const flags = searchState.matchCase ? "g" : "gi";
    const regex = new RegExp(pattern, flags);

    searchState.regexError = null;
    return regex;
  } catch (e) {
    if (searchState.useRegex && searchState.findText) {
      searchState.regexError = e instanceof Error ? e.message : translate("findReplace.invalidRegex");
    } else {
      searchState.regexError = null;
    }
    return null;
  }
}
