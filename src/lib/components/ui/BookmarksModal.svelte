<script lang="ts">
import Bookmark from "lucide-svelte/icons/bookmark";
import Pen from "lucide-svelte/icons/pen";
import Plus from "lucide-svelte/icons/plus";
import Trash2 from "lucide-svelte/icons/trash-2";
import { slide } from "svelte/transition";
import { tooltip } from "$lib/actions/tooltip";
import { openDialog } from "$lib/commands/dialog";
import Input from "$lib/components/ui/Input.svelte";
import Modal from "$lib/components/ui/Modal.svelte";
import ModalSearchHeader from "$lib/components/ui/ModalSearchHeader.svelte";
import SortSelect from "$lib/components/ui/SortSelect.svelte";
import { t } from "$lib/i18n";
import {
  addBookmark,
  deleteBookmark,
  isBookmarked,
  loadBookmarks,
  updateAccessTime,
  updateBookmark,
} from "$lib/stores/bookmarkStore.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { callBackend } from "$lib/utils/backend";
import { CONFIG } from "$lib/utils/config";
import { formatTimestampAsDate } from "$lib/utils/date";
import { getFilename } from "$lib/utils/fileValidation";
import { createListNavigation } from "$lib/utils/listNavigation.svelte";
import { scrollIntoView } from "$lib/utils/modalUtils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenFile: (path: string) => void;
  position?: "center" | "top";
}

let { isOpen = $bindable(false), onClose, onOpenFile, position = "top" }: Props = $props();

type SortOption = "date-added" | "alphabetical" | "last-accessed";
type SortDirection = "asc" | "desc";

let searchQuery = $state("");
let editingId = $state<string | null>(null);
let editTitle = $state("");
let editTags = $state("");
let showAddForm = $state(false);
let addPath = $state("");
let addTitle = $state("");
let addTags = $state("");
let browseError = $state("");
let sortBy = $state<SortOption>("date-added");
let sortDirection = $state<SortDirection>("desc");
let deletingIds = $state(new Set<string>());

function sortByField<T>(items: T[], getField: (item: T) => string, direction: SortDirection): void {
  items.sort((a, b) => {
    const aVal = getField(a);
    const bVal = getField(b);
    return direction === "desc" ? bVal.localeCompare(aVal) : aVal.localeCompare(bVal);
  });
}

$effect(() => {
  if (isOpen && !appContext.bookmarks.isLoaded) {
    loadBookmarks();
  }
  if (!isOpen) {
    searchQuery = "";
    editingId = null;
    showAddForm = false;
    browseError = "";
    deletingIds = new Set();
  }
});

const nav = createListNavigation(
  () => sortedBookmarks.length,
  (index) => {
    const bookmark = sortedBookmarks[index];
    if (bookmark && editingId !== bookmark.id) {
      handleOpenBookmark(bookmark);
    }
  },
);

// Reset selection when search query or sort changes
$effect(() => {
  void searchQuery;
  void sortBy;
  void sortDirection;
  nav.reset();
});

let filteredBookmarks = $derived(
  appContext.bookmarks.bookmarks.filter((bookmark) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLowerCase();
    const titleMatch = bookmark.title.toLowerCase().includes(query);
    const pathMatch = bookmark.path.toLowerCase().includes(query);
    const tagsMatch = bookmark.tags.some((tag) => tag.toLowerCase().includes(query));
    return titleMatch || pathMatch || tagsMatch;
  }),
);

let sortedBookmarks = $derived(
  (() => {
    const sorted = [...filteredBookmarks].filter((b) => !deletingIds.has(b.id));
    switch (sortBy) {
      case "date-added":
        sortByField(sorted, (b) => b.created || "", sortDirection);
        break;
      case "alphabetical":
        sortByField(sorted, (b) => b.title.toLowerCase(), sortDirection);
        break;
      case "last-accessed":
        sortByField(sorted, (b) => b.last_accessed || b.created || "", sortDirection);
        break;
    }
    return sorted;
  })(),
);

async function handleOpenBookmark(bookmark: (typeof appContext.bookmarks.bookmarks)[0]) {
  await updateAccessTime(bookmark.id);
  onOpenFile(bookmark.path);
  onClose();
}

function startEdit(bookmark: (typeof appContext.bookmarks.bookmarks)[0]) {
  editingId = bookmark.id;
  editTitle = bookmark.title;
  editTags = bookmark.tags.join(", ");
}

function cancelEdit() {
  editingId = null;
  editTitle = "";
  editTags = "";
}

async function saveEdit(id: string) {
  const tags = editTags
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  if (!(await updateBookmark(id, editTitle, tags))) return;
  editingId = null;
  editTitle = "";
  editTags = "";
}

async function handleDelete(id: string, e: MouseEvent) {
  e.stopPropagation();
  deletingIds = new Set([...deletingIds, id]);
  setTimeout(() => {
    void removeBookmark(id);
  }, CONFIG.UI_TIMING.ROW_REMOVE_MS);
}

async function removeBookmark(id: string) {
  await deleteBookmark(id);
  deletingIds = new Set([...deletingIds].filter((deleted) => deleted !== id));
}

function startAdd() {
  showAddForm = true;
  addPath = "";
  addTitle = "";
  addTags = "";
  browseError = "";
}

async function handleBrowse() {
  try {
    const selected = await openDialog({
      filters: [{ name: $t("bookmarks.markdownFilter"), extensions: ["md", "markdown", "txt"] }],
    });
    if (selected && typeof selected === "string") {
      addPath = selected;
      browseError = "";
      const filename = getFilename(selected);
      const titleWithoutExt = filename.replace(/\.[^/.]+$/, "");
      if (!addTitle) addTitle = titleWithoutExt;
    }
  } catch (_error) {
    browseError = $t("bookmarks.browseError");
  }
}

async function handleAddBookmark() {
  if (!addPath || !addTitle) return;
  try {
    await callBackend("get_file_metadata", { path: addPath }, "File:Metadata");
  } catch (_error) {
    browseError = $t("bookmarks.missingFile");
    return;
  }
  if (isBookmarked(addPath)) {
    browseError = $t("bookmarks.alreadyBookmarked");
    return;
  }
  const tags = addTags
    .split(",")
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  const { bookmark, isNew } = await addBookmark(addPath, addTitle, tags);
  if (!appContext.bookmarks.bookmarks.some((b) => b.id === bookmark.id)) return;
  if (!isNew) {
    browseError = $t("bookmarks.alreadyBookmarked");
    return;
  }
  showAddForm = false;
  addPath = "";
  addTitle = "";
  addTags = "";
  browseError = "";
}

// Created timestamps are "YYYYMMDD / HHMMSS"; imported files may carry any string.
function formatDate(timestamp: string | null): string {
  if (!timestamp) return $t("bookmarks.never");
  return formatTimestampAsDate(timestamp) ?? timestamp;
}

function toggleSortDirection() {
  sortDirection = sortDirection === "asc" ? "desc" : "asc";
}

function handleKeydown(e: KeyboardEvent) {
  nav.handleKeydown(e);
}
</script>

<Modal bind:isOpen {onClose} {position}>
  {#snippet header()}
    <ModalSearchHeader
      title={$t("bookmarks.title")}
      icon={Bookmark}
      bind:searchValue={searchQuery}
      focusDelay={CONFIG.UI_TIMING.FOCUS_IMMEDIATE_MS}
      searchPlaceholder={$t("bookmarks.placeholder")}
      {onClose}
      onKeydown={handleKeydown}
    >
      {#snippet extraActions()}
        <SortSelect
          bind:value={sortBy}
          options={[
            { value: "date-added", label: $t("bookmarks.sortDateAdded") },
            { value: "alphabetical", label: $t("bookmarks.sortAlphabetical") },
            { value: "last-accessed", label: $t("bookmarks.sortLastAccessed") },
          ]}
          direction={sortDirection}
          onToggleDirection={toggleSortDirection}
        />

        <button
          type="button"
          class="btn-icon btn-icon--accent ml-2 shrink-0"
          onclick={startAdd}
          title={$t("bookmarks.addBookmark")}
        >
          <Plus size={16} />
        </button>
      {/snippet}
    </ModalSearchHeader>
  {/snippet}

  {#if showAddForm}
    <div class="bg-bg-input bg-border-primary border-b px-4 py-3">
      <div class="space-y-2">
        <div class="flex gap-2">
          <Input
            bind:value={addPath}
            type="text"
            placeholder={$t("bookmarks.filePathPlaceholder")}
            class="bg-bg-panel flex-1"
          />
          <button type="button" onclick={handleBrowse} class="btn-base btn-sm">
            {$t("common.browse")}
          </button>
        </div>
        <Input
          bind:value={addTitle}
          type="text"
          placeholder={$t("bookmarks.bookmarkTitlePlaceholder")}
          class="bg-bg-panel"
        />
        <Input bind:value={addTags} type="text" placeholder={$t("bookmarks.tagsPlaceholder")} class="bg-bg-panel" />
        {#if browseError}
          <div class="text-ui-sm text-danger">{browseError}</div>
        {/if}
        <div class="flex justify-end gap-2">
          <button type="button" onclick={() => (showAddForm = false)} class="btn-base btn-sm btn-secondary">
            {$t("common.cancel")}
          </button>
          <button
            type="button"
            onclick={handleAddBookmark}
            disabled={!addPath || !addTitle}
            class="btn-base btn-sm btn-primary"
          >
            {$t("common.add")}
          </button>
        </div>
      </div>
    </div>
  {/if}

  <div class="text-ui flex flex-col gap-2 p-4">
    {#if sortedBookmarks.length > 0}
      {#each sortedBookmarks as bookmark, index (bookmark.id)}
        {const isSelected = $derived(index === nav.selectedIndex)}
        <div
          out:slide={{ duration: 200 }}
          class={[
            "list-row list-row--stacked overflow-hidden rounded border transition-colors",
            isSelected && "border-transparent",
          ]}
          data-selected={isSelected}
          {@attach scrollIntoView(isSelected)}
        >
          {#if editingId === bookmark.id}
            <div class="space-y-2">
              <Input bind:value={editTitle} type="text" />
              <Input bind:value={editTags} type="text" placeholder={$t("bookmarks.tagsPlaceholder")} />
              <div class="flex justify-end gap-2">
                <button type="button" onclick={cancelEdit} class="btn-base btn-sm btn-secondary">
                  {$t("common.cancel")}
                </button>
                <button type="button" onclick={() => saveEdit(bookmark.id)} class="btn-base btn-sm btn-primary">
                  {$t("common.save")}
                </button>
              </div>
            </div>
          {:else}
            <div class="flex items-start gap-3">
              <div
                role="button"
                tabindex="0"
                class="flex min-w-0 flex-1 items-start gap-3"
                onclick={() => handleOpenBookmark(bookmark)}
                onkeydown={(e) => {
                  if (e.target === e.currentTarget && e.key === "Enter") handleOpenBookmark(bookmark);
                }}
              >
                <div class="min-w-0 flex-1">
                  <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span class="min-w-0 truncate font-medium">{bookmark.title}</span>
                    <span class="opacity-40">|</span>
                    <span class="row-meta text-ui-sm">{formatDate(bookmark.created)}</span>
                    {#if bookmark.tags.length > 0}
                      <span class="opacity-40">|</span>
                    {/if}
                    {#each bookmark.tags as tag (tag)}
                      <span class="row-tag text-ui-sm rounded px-1.5 py-0.5">
                        {tag}
                      </span>
                    {/each}
                  </div>
                  <div class="text-ui-sm mt-1 min-w-0 truncate opacity-60" {@attach tooltip(bookmark.path)}>
                    {bookmark.path}
                  </div>
                </div>
              </div>
              <div class="flex shrink-0 gap-1">
                <button
                  type="button"
                  onclick={(e) => {
                    e.stopPropagation();
                    startEdit(bookmark);
                  }}
                  class="btn-icon p-1.5"
                  aria-label={$t("bookmarks.editBookmark")}
                >
                  <Pen size={14} />
                </button>
                <button
                  type="button"
                  onclick={(e) => handleDelete(bookmark.id, e)}
                  class="btn-icon btn-icon--danger p-1.5"
                  aria-label={$t("bookmarks.deleteBookmark")}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          {/if}
        </div>
      {/each}
    {:else if searchQuery}
      <div class="empty-state">{$t("bookmarks.noMatch")}</div>
    {:else if appContext.bookmarks.bookmarks.length === 0}
      <div class="empty-state">
        <Bookmark size={48} class="mx-auto mb-2 opacity-30" />
        <div class="mb-1">{$t("bookmarks.none")}</div>
        <div class="text-ui-sm opacity-70">
          {$t("bookmarks.helper")}
        </div>
      </div>
    {/if}
  </div>
</Modal>
