<script lang="ts">
import Zap from "lucide-svelte/icons/zap";
import { tick } from "svelte";
import type { Command } from "$lib/commands/commands";
import { commandLabel } from "$lib/commands/helpers";
import Modal from "$lib/components/ui/Modal.svelte";
import ModalSearchHeader from "$lib/components/ui/ModalSearchHeader.svelte";
import SortSelect from "$lib/components/ui/SortSelect.svelte";
import type { MessageKey } from "$lib/i18n";
import { t } from "$lib/i18n";
import { recordCommandUsage, settingsState } from "$lib/stores/settingsState.svelte";
import { SORT_LABEL_KEYS, SORT_MODES, sortCommands } from "$lib/utils/commandPaletteSort";
import { createListNavigation } from "$lib/utils/listNavigation.svelte";
import { scrollIntoView } from "$lib/utils/modalUtils";
import { saveSettings } from "$lib/utils/settings";
import { shortcutManager } from "$lib/utils/shortcuts";

let {
  isOpen = $bindable(false),
  commands = [],
  onClose = () => {},
}: {
  isOpen: boolean;
  commands: Command[];
  onClose?: () => void;
} = $props();

let query = $state("");
let inputRef: HTMLInputElement | undefined = $state();

function categoryLabel(category: MessageKey): string {
  return $t(category);
}

let filteredCommands = $derived(
  commands.filter((c: Command) => commandLabel(c).toLowerCase().includes(query.toLowerCase())),
);

let sortDirection = $derived(settingsState.commandPaletteSortDirections[settingsState.commandPaletteSort] ?? "asc");

const sortOptions = $derived(SORT_MODES.map((mode) => ({ value: mode, label: $t(SORT_LABEL_KEYS[mode]) })));

let flatOps = $derived(
  sortCommands(
    filteredCommands,
    settingsState.commandPaletteSort,
    sortDirection,
    settingsState.commandUsage,
    settingsState.commandUsageCounts,
  ),
);

let flatOpsIndex = $derived(new Map(flatOps.map((c: Command, i: number) => [c, i])));

let displayGroups = $derived(
  (() => {
    if (settingsState.commandPaletteSort !== "categories") {
      return [{ category: null as MessageKey | null, commands: flatOps }];
    }
    const byCategory = new Map<MessageKey, Command[]>();
    for (const c of flatOps) {
      let list = byCategory.get(c.category);
      if (!list) {
        list = [];
        byCategory.set(c.category, list);
      }
      list.push(c);
    }
    return [...byCategory.entries()].map(([category, commands]) => ({
      category,
      commands,
    }));
  })(),
);

const nav = createListNavigation(
  () => flatOps.length,
  (index) => execute(flatOps[index]),
);

$effect(() => {
  if (isOpen) {
    query = "";
    nav.reset();
    tick().then(() => inputRef?.focus());
  }
});

$effect(() => {
  void query;
  void settingsState.commandPaletteSort;
  void sortDirection;
  nav.reset();
});

$effect(() => {
  const el = inputRef;
  if (!el) return;
  const handler = (e: KeyboardEvent) => nav.handleKeydown(e);
  el.addEventListener("keydown", handler);
  return () => el.removeEventListener("keydown", handler);
});

async function execute(command: Command) {
  if (!command) return;
  const result = await command.handler?.();
  if (result === false) return;
  recordCommandUsage(command.id);
  close();
}

function close() {
  isOpen = false;
  if (onClose) onClose();
}

function toggleSortDirection() {
  settingsState.commandPaletteSortDirections[settingsState.commandPaletteSort] =
    sortDirection === "asc" ? "desc" : "asc";
  saveSettings();
}
</script>

<Modal bind:isOpen {onClose}>
  {#snippet header()}
    <ModalSearchHeader
      title={$t("commandPalette.title")}
      icon={Zap}
      bind:searchValue={query}
      bind:inputRef
      searchPlaceholder={$t("commandPalette.placeholder")}
      onClose={close}
    >
      {#snippet extraActions()}
        <SortSelect
          bind:value={settingsState.commandPaletteSort}
          onValueChange={() => saveSettings()}
          options={sortOptions}
          direction={sortDirection}
          onToggleDirection={toggleSortDirection}
          title={$t("commandPalette.sortBy")}
        />
      {/snippet}
    </ModalSearchHeader>
  {/snippet}

  <div class="space-y-6 p-4">
    {#if flatOps.length > 0}
      {#each displayGroups as group (group.category ?? "__all__")}
        <div>
          {#if group.category}
            <div class="mb-3 flex items-center gap-2">
              <Zap size={16} class="text-accent-secondary" />
              <h3 class="text-fg-default text-ui font-semibold tracking-wide uppercase">
                {categoryLabel(group.category)}
              </h3>
            </div>
          {/if}
          <div class="flex flex-col gap-2">
            {#each group.commands as command (command.id)}
              {const globalIndex = $derived(flatOpsIndex.get(command))}
              {const isSelected = $derived(globalIndex === nav.selectedIndex)}
              {const shortcut = $derived(shortcutManager.getShortcutDisplay(command.id))}
              <button
                type="button"
                class="list-row flex items-center gap-3 rounded border text-left transition-colors outline-none"
                data-selected={isSelected}
                {@attach scrollIntoView(isSelected)}
                onclick={() => execute(command)}
              >
                <div class="text-ui min-w-0 flex-1 truncate font-medium">{commandLabel(command)}</div>
                {#if shortcut}
                  <span class="text-ui-sm shrink-0 opacity-60">{shortcut}</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
    {:else}
      <div class="empty-state">
        <Zap size={48} class="mx-auto mb-2 opacity-30" />
        <div>{$t("commandPalette.noMatch")}</div>
      </div>
    {/if}
  </div>
</Modal>
