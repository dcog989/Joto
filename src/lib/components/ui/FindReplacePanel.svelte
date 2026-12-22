<script lang="ts">
import { closeSearchPanel, findNext, findPrevious, openSearchPanel, replaceAll, replaceNext } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import ArrowRightLeft from "lucide-svelte/icons/arrow-right-left";
import CaseSensitive from "lucide-svelte/icons/case-sensitive";
import ChevronDown from "lucide-svelte/icons/chevron-down";
import ChevronUp from "lucide-svelte/icons/chevron-up";
import File from "lucide-svelte/icons/file";
import Files from "lucide-svelte/icons/files";
import Regex from "lucide-svelte/icons/regex";
import Replace from "lucide-svelte/icons/replace";
import ReplaceAll from "lucide-svelte/icons/replace-all";
import WholeWord from "lucide-svelte/icons/whole-word";
import X from "lucide-svelte/icons/x";
import { onDestroy, onMount, tick, untrack } from "svelte";
import { tooltip } from "$lib/actions/tooltip";
import Input from "$lib/components/ui/Input.svelte";
import SearchInput from "$lib/components/ui/SearchInput.svelte";
import { t } from "$lib/i18n";
import { appContext } from "$lib/stores/state.svelte";
import { showToast } from "$lib/stores/toastStore.svelte";
import { CONFIG } from "$lib/utils/config";
import { runFlushFunctions } from "$lib/utils/editorCommands";
import {
  clearSearch,
  replaceAllInTabs,
  searchAllTabs,
  searchState,
  selectNearestMatch,
  updateSearchEditor,
} from "$lib/utils/searchManager.svelte";
import { isModalOpen } from "$lib/utils/shortcuts";
import { debounce } from "$lib/utils/timing";

let {
  isOpen = $bindable(false),
  barHeight = $bindable(0),
  barElement = $bindable<HTMLElement | null>(null),
  cmView,
}: {
  isOpen?: boolean;
  barHeight?: number;
  barElement?: HTMLElement | null;
  cmView: (EditorView & { flushPendingContent?: () => void }) | undefined;
} = $props();

let searchScope = $state<"current" | "all">("current");
let isReplaceMode = $state(appContext.interface.isReplaceMode);
let searchInputRef = $state<HTMLInputElement>();
let panelRef = $state<HTMLDivElement>();
let wasOpen = false;
let isMouseOver = $state(false);
// True between a keystroke and the debounced search, when match counts are stale.
let searchPending = $state(false);
let panelOpacity = $derived(isMouseOver ? 1 : appContext.settings.findPanelOpacity / 100);
let inputBackground = $derived(`color-mix(in srgb, var(--surface-input) ${panelOpacity * 100}%, transparent)`);
let hasMatches = $derived(
  searchScope === "current" ? searchState.currentMatches > 0 : searchState.allTabsResults.size > 0,
);

export function focusInput() {
  if (searchInputRef) {
    searchInputRef.focus();
    searchInputRef.select();
  }
}

export function setReplaceMode(enable: boolean) {
  isReplaceMode = enable;
}

$effect(() => {
  const currentlyOpen = isOpen;

  if (currentlyOpen && !wasOpen) {
    if (cmView) openSearchPanel(cmView);
    wasOpen = true;

    // Prefill with selected text if available
    untrack(() => {
      if (cmView) {
        const selection = cmView.state.selection.main;
        if (selection.from !== selection.to) {
          // Text is selected, use it as the search term
          const selectedText = cmView.state.doc.sliceString(selection.from, selection.to);
          if (selectedText) {
            searchState.findText = selectedText;
          }
        }
        updateSearchEditor(cmView);
      }
    });

    tick().then(focusInput);
  } else if (!currentlyOpen && wasOpen) {
    cancelPendingSearch();
    if (cmView) closeSearchPanel(cmView);
    wasOpen = false;
    clearSearch(cmView);
    // Restore editor focus for close paths that don't go through close()
    // (e.g. ctrl+f toggling the panel shut).
    cmView?.focus();
  }
});

$effect(() => {
  barElement = panelRef ?? null;
});

$effect(() => {
  if (!isOpen || !panelRef) {
    barHeight = 0;
    return;
  }
  const el = panelRef;
  const observer = new ResizeObserver(() => {
    barHeight = el.offsetHeight;
  });
  observer.observe(el);
  barHeight = el.offsetHeight;
  return () => observer.disconnect();
});

$effect(() => {
  const view = cmView;
  if (isOpen && view) {
    untrack(() => executeSearch(view));
  }
});

function close() {
  cancelPendingSearch();
  isOpen = false;
  clearSearch(cmView);
  cmView?.focus();
}

function executeSearch(view: EditorView) {
  if (searchScope === "current") {
    if (searchState.findText) {
      selectNearestMatch(view);
    } else {
      updateSearchEditor(view);
    }
  } else {
    runFlushFunctions();
    clearSearch(view);
    void searchAllTabs();
  }
}

const debouncedSearch = debounce((view: EditorView) => {
  searchPending = false;
  executeSearch(view);
}, CONFIG.EDITOR.SEARCH_DEBOUNCE_MS);

const debouncedReplace = debounce((view: EditorView) => {
  updateSearchEditor(view);
}, CONFIG.EDITOR.SEARCH_DEBOUNCE_MS);

function cancelPendingSearch() {
  debouncedSearch.clear();
  debouncedReplace.clear();
  searchPending = false;
}

/** Install the current query before a CodeMirror action, even if its debounce has not fired. */
function syncSearchQuery(view: EditorView): boolean {
  cancelPendingSearch();
  updateSearchEditor(view);
  return !searchState.regexError;
}

function onInput() {
  if (!cmView) return;
  searchPending = true;
  debouncedSearch(cmView);
}

function onScopeChange() {
  if (cmView) executeSearch(cmView);
}

function toggleMatchCase() {
  searchState.matchCase = !searchState.matchCase;
  if (cmView) executeSearch(cmView);
}

function toggleWholeWord() {
  searchState.matchWholeWord = !searchState.matchWholeWord;
  if (cmView) executeSearch(cmView);
}

function toggleRegex() {
  searchState.useRegex = !searchState.useRegex;
  if (cmView) executeSearch(cmView);
}

function toggleScope() {
  searchScope = searchScope === "current" ? "all" : "current";
  onScopeChange();
}

function onReplaceInput() {
  if (!cmView) return;
  debouncedReplace(cmView);
}

function onFindNext() {
  if (!cmView) return;
  if (!syncSearchQuery(cmView)) {
    searchInputRef?.focus();
    return;
  }
  findNext(cmView);
  updateSearchEditor(cmView);
  searchInputRef?.focus();
}

function onFindPrevious() {
  if (!cmView) return;
  if (!syncSearchQuery(cmView)) {
    searchInputRef?.focus();
    return;
  }
  findPrevious(cmView);
  updateSearchEditor(cmView);
  searchInputRef?.focus();
}

function onReplace() {
  if (!cmView || !syncSearchQuery(cmView)) return;
  replaceNext(cmView);
  updateSearchEditor(cmView);
}

async function onReplaceAll(): Promise<void> {
  if (searchScope === "current") {
    if (!cmView || !syncSearchQuery(cmView)) return;
    replaceAll(cmView);
    updateSearchEditor(cmView);
  } else {
    runFlushFunctions();
    const count = await replaceAllInTabs();
    if (count > 0) {
      showToast("success", $t("findReplace.replacedCount", { count }));
    }
  }
}

function getFocusableItems(): HTMLElement[] {
  if (!panelRef) return [];
  return [...panelRef.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])")].filter(
    (el) => el.offsetParent !== null,
  );
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === "Tab" || e.key === "ISO_Left_Tab") {
    const shiftTab = e.shiftKey || e.key === "ISO_Left_Tab";
    const items = getFocusableItems();
    const first = items[0];
    const last = items[items.length - 1];
    if (first && last) {
      if (shiftTab && e.target === first) {
        e.preventDefault();
        last.focus();
        return;
      }
      if (!shiftTab && e.target === last) {
        e.preventDefault();
        first.focus();
        return;
      }
    }
  }
  if (e.key === "Escape") {
    e.stopPropagation();
    close();
  } else if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
    // Buttons need Enter for their own click; only the text fields act on it.
    if (isReplaceMode && e.ctrlKey) {
      e.preventDefault();
      void onReplaceAll();
    } else if (searchScope === "current") {
      e.preventDefault();
      if (e.shiftKey) {
        onFindPrevious();
      } else {
        onFindNext();
      }
    }
  } else if ((e.key === "f" || e.key === "h") && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "h") isReplaceMode = true;
    focusInput();
  }
}

function handleGlobalKeydown(e: KeyboardEvent) {
  if (e.key === "F3") {
    if (isModalOpen()) return;
    e.preventDefault();
    e.stopPropagation();

    if (!searchState.findText && !isOpen) {
      isOpen = true;
      return;
    }

    if (!isOpen) isOpen = true;

    if (e.shiftKey) {
      onFindPrevious();
    } else {
      onFindNext();
    }
  }
}

function handleBlur(e: FocusEvent) {
  if (!appContext.settings.findPanelCloseOnBlur) return;

  // Decide from the blur event's relatedTarget instead of a deferred
  // activeElement check: opening the panel schedules a focusInput() that can
  // land after the blur and re-focus the search field, so a delayed check
  // would see focus back inside the panel and never close it.
  const next = e.relatedTarget;
  if (next instanceof Node && panelRef?.contains(next)) return;
  if (isMouseOver) return;
  close();
}

function navigateToTab(tabId: string) {
  appContext.app.activeTabId = tabId;
}

onMount(() => {
  window.addEventListener("keydown", handleGlobalKeydown, { capture: true });
  return () => {
    window.removeEventListener("keydown", handleGlobalKeydown, { capture: true });
  };
});

onDestroy(cancelPendingSearch);
</script>

{#if isOpen}
  <div
    bind:this={panelRef}
    class="find-bar bg-bg-panel absolute top-0 right-0 left-0 z-50 flex flex-col border-b"
    style:background-color={`color-mix(in srgb, var(--surface-2) ${panelOpacity * 100}%, transparent)`}
    onkeydown={handleKeydown}
    onfocusout={handleBlur}
    onmouseenter={() => (isMouseOver = true)}
    onmouseleave={() => (isMouseOver = false)}
    role="dialog"
    aria-label={$t("findReplace.aria")}
    tabindex="-1"
  >
    <div class="find-row flex items-center gap-2 px-2 py-1">
      <div class="find-field relative min-w-0 flex-1">
        <SearchInput
          bind:ref={searchInputRef}
          bind:value={searchState.findText}
          aria-label={$t("findReplace.find")}
          placeholder={$t("findReplace.find")}
          class={searchState.regexError || (searchState.findText && !hasMatches && !searchPending)
            ? "border-danger"
            : searchState.findText && hasMatches
              ? "border-match"
              : ""}
          inputStyle={`padding-right: 8rem; background-color: ${inputBackground}`}
          oninput={onInput}
          spellcheck="false"
        >
          {#snippet trailing()}
            <div class="flex items-center gap-0.5">
              <button
                type="button"
                class="btn-icon h-6 w-6"
                aria-pressed={searchState.matchCase}
                aria-label={$t(searchState.matchCase ? "findReplace.ignoreCase" : "findReplace.matchCase")}
                onclick={toggleMatchCase}
                {@attach tooltip($t(searchState.matchCase ? "findReplace.ignoreCase" : "findReplace.matchCase"))}
              >
                <CaseSensitive size={16} />
              </button>
              <button
                type="button"
                class="btn-icon h-6 w-6"
                aria-pressed={searchState.matchWholeWord}
                aria-label={$t(searchState.matchWholeWord ? "findReplace.partialWords" : "findReplace.wholeWord")}
                onclick={toggleWholeWord}
                {@attach tooltip($t(searchState.matchWholeWord ? "findReplace.partialWords" : "findReplace.wholeWord"))}
              >
                <WholeWord size={16} />
              </button>
              <button
                type="button"
                class="btn-icon h-6 w-6"
                aria-pressed={searchState.useRegex}
                aria-label={$t(searchState.useRegex ? "findReplace.literalText" : "findReplace.regex")}
                onclick={toggleRegex}
                {@attach tooltip($t(searchState.useRegex ? "findReplace.literalText" : "findReplace.regex"))}
              >
                <Regex size={16} />
              </button>
              <button
                type="button"
                class="btn-icon h-6 w-6"
                aria-pressed={searchScope === "all"}
                aria-label={$t(searchScope === "all" ? "findReplace.currentDocument" : "findReplace.allOpenDocuments")}
                onclick={toggleScope}
                {@attach tooltip(
                  searchScope === "all" ? $t("findReplace.currentDocument") : $t("findReplace.allOpenDocuments"),
                )}
              >
                {#if searchScope === "all"}
                  <Files size={16} />
                {:else}
                  <File size={16} />
                {/if}
              </button>
            </div>
          {/snippet}
        </SearchInput>
      </div>

      <div class="text-fg-muted min-w-8 text-center text-ui whitespace-nowrap {hasMatches ? "" : "opacity-50"}">
        {#if searchScope === "current"}
          {searchState.currentMatches > 0 ? searchState.currentIndex + 1 : 0}
          / {searchState.currentMatches}
        {:else if searchState.allTabsResults.size > 0}
          {$t("findReplace.tabs", { count: searchState.allTabsResults.size })}
        {:else}
          {$t("findReplace.zeroTabs")}
        {/if}
      </div>

      <button
        type="button"
        class="btn-icon h-7 w-7"
        onclick={onFindPrevious}
        disabled={searchScope === "all" || !!searchState.regexError}
        aria-label={$t("common.previous")}
        {@attach tooltip($t("common.previous"))}
      >
        <ChevronUp size={18} />
      </button>
      <button
        type="button"
        class="btn-icon h-7 w-7"
        onclick={onFindNext}
        disabled={searchScope === "all" || !!searchState.regexError}
        aria-label={$t("common.next")}
        {@attach tooltip($t("common.next"))}
      >
        <ChevronDown size={18} />
      </button>
      <div class="border-border-primary h-4 border-l"></div>
      <button
        type="button"
        class="btn-icon h-7 w-7"
        aria-pressed={isReplaceMode}
        aria-label={$t(isReplaceMode ? "findReplace.hideReplace" : "findReplace.showReplace")}
        onclick={() => (isReplaceMode = !isReplaceMode)}
        {@attach tooltip($t(isReplaceMode ? "findReplace.hideReplace" : "findReplace.showReplace"))}
      >
        <ArrowRightLeft size={16} />
      </button>
      <div class={["find-tail flex min-w-0 items-center gap-2", isReplaceMode && "replace-mode"]}>
        {#if isReplaceMode}
          <div class="replace-field min-w-0 flex-1">
            <Input
              type="text"
              bind:value={searchState.replaceText}
              placeholder={$t("findReplace.replace")}
              style={`background-color: ${inputBackground}`}
              oninput={onReplaceInput}
              spellcheck="false"
            />
          </div>
          <button
            type="button"
            class="btn-icon h-7 w-7"
            onclick={onReplace}
            disabled={searchScope === "all" || !!searchState.regexError}
            aria-label={$t("common.replace")}
            {@attach tooltip($t("common.replace"))}
          >
            <Replace size={16} />
          </button>
          <button
            type="button"
            class="btn-icon h-7 w-7"
            onclick={() => void onReplaceAll()}
            disabled={!!searchState.regexError}
            aria-label={$t("findReplace.replaceAll")}
            {@attach tooltip($t("findReplace.replaceAll"))}
          >
            <ReplaceAll size={16} />
          </button>
        {/if}
        <button
          type="button"
          class="btn-icon ml-auto h-7 w-7"
          aria-label={$t("findReplace.closeEsc")}
          onclick={close}
          {@attach tooltip($t("findReplace.closeEsc"))}
        >
          <X size={16} />
        </button>
      </div>
    </div>

    {#if searchState.regexError}
      <div class="text-danger bg-danger/10 border-danger/30 mx-2 mb-1 rounded border px-2 py-1 text-ui-sm">
        {searchState.regexError}
      </div>
    {/if}

    {#if searchScope === "all" && searchState.allTabsResults.size > 0}
      <div class="flex max-h-50 flex-col gap-1 overflow-y-auto px-2 pb-1">
        <div class="text-fg-muted mb-1 text-ui font-semibold">{$t("findReplace.results")}</div>
        {#each [...searchState.allTabsResults.entries()] as [tabId, count] (tabId)}
          {const tab = $derived(appContext.editor.tabs.find((t) => t.id === tabId))}
          {#if tab}
            <button
              type="button"
              class="bg-bg-hover hover:bg-bg-active flex w-full items-center justify-between rounded border-none p-1.5 px-2 text-left transition-colors"
              onclick={() => navigateToTab(tabId)}
            >
              <span class="text-fg-default overflow-hidden text-ui text-ellipsis whitespace-nowrap">{tab.title}</span>
              <span class="text-fg-muted bg-bg-panel rounded-xl px-2 py-0.5 text-ui-sm">{count}</span>
            </button>
          {/if}
        {/each}
      </div>
    {/if}
  </div>
{/if}

<style>
/* The bar spans the editor's padding box, which includes the minimap and
   scrollbar columns; both tracks sit at z-index 60, above the bar's z-50. */
.find-bar {
  z-index: 70;
}

.find-field,
.replace-field {
  max-width: 460px;
}

/* The bar sits in the editor pane, so a window breakpoint would be wrong:
   wrap when the row itself runs out of room. */
.find-row {
  flex-wrap: wrap;
}

/* Enough for the four inline buttons and a few characters of query. */
.find-field {
  min-width: 12rem;
}

.replace-field {
  min-width: 8rem;
}

/* The close button travels with the replace controls, so a wrapped row never
   leaves it alone on its own line. */
.find-tail:not(.replace-mode) {
  margin-left: auto;
}

/* replace field (8rem) + three buttons (5.25rem) + three gaps (1.5rem) */
.find-tail.replace-mode {
  flex: 1;
  min-width: 14.75rem;
}

.find-bar .btn-icon:focus-visible {
  background-color: var(--surface-active);
  color: var(--accent-secondary);
  outline: 2px solid var(--accent-primary);
  outline-offset: -2px;
}

.find-field .btn-icon[aria-pressed="true"] {
  color: #ffd43b;
}
</style>
