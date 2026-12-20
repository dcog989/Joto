<script lang="ts">
import Keyboard from "lucide-svelte/icons/keyboard";
import RotateCcw from "lucide-svelte/icons/rotate-ccw";
import { tick } from "svelte";
import type { Command } from "$lib/commands/commands";
import { commandLabel } from "$lib/commands/helpers";
import Modal from "$lib/components/ui/Modal.svelte";
import ModalSearchHeader from "$lib/components/ui/ModalSearchHeader.svelte";
import { MODAL_CONSTRAINTS } from "$lib/config/modalSizes";
import type { MessageKey } from "$lib/i18n";
import { t } from "$lib/i18n";
import { appContext } from "$lib/stores/state.svelte";
import { CONFIG } from "$lib/utils/config";
import { createListNavigation } from "$lib/utils/listNavigation.svelte";
import { scrollIntoView } from "$lib/utils/modalUtils";
import { saveSettings } from "$lib/utils/settings";
import { isReservedShortcut, shortcutManager, UNBOUND } from "$lib/utils/shortcuts";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onBack: () => void;
}

let { isOpen = $bindable(false), onClose, onBack }: Props = $props();

let searchQuery = $state("");
let searchInputEl = $state<HTMLInputElement>();
let recordingCommandId = $state<string | null>(null);
let conflictCommand = $state<{ command: Command | null; key: string; targetId: string } | null>(null);
let conflictPanel = $state<HTMLDivElement>();

$effect(() => {
  if (!conflictCommand) return;
  tick().then(() => {
    if (!conflictCommand) return;
    conflictPanel?.querySelector<HTMLButtonElement>("button:not([disabled])")?.focus();
  });
});

const nav = createListNavigation(
  () => flatShortcuts.length,
  (index) => {
    const def = flatShortcuts[index];
    if (def) startRecording(def.id);
  },
);

$effect(() => {
  if (isOpen) {
    searchQuery = "";
    nav.reset();
  } else {
    // Closing mid-recording must restore the global shortcut handler and the listener.
    stopRecording();
    conflictCommand = null;
  }
});

$effect(() => {
  void searchQuery;
  nav.reset();
});

function startRecording(commandId: string) {
  recordingCommandId = commandId;
  shortcutManager.setEnabled(false);
  window.addEventListener("keydown", handleRecordKey, { capture: true });
}

function handleRecordKey(e: KeyboardEvent) {
  if (!recordingCommandId) return;
  e.preventDefault();
  e.stopPropagation();

  if (e.key === "Escape") {
    stopRecording();
    return;
  }
  if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;

  const keyStr = shortcutManager.getEventKey(e);

  if (isReservedShortcut(keyStr)) {
    conflictCommand = { command: null, key: keyStr, targetId: recordingCommandId };
    stopRecording();
    return;
  }

  const conflict = shortcutManager.findCommandByShortcut(keyStr, recordingCommandId);
  if (conflict) {
    conflictCommand = { command: conflict, key: keyStr, targetId: recordingCommandId };
    stopRecording();
    return;
  }

  assignShortcut(recordingCommandId, keyStr);
}

function assignShortcut(commandId: string, key: string) {
  appContext.settings.customShortcuts[commandId] = key;
  saveSettings();
  stopRecording();
}

function handleReassign() {
  const conflict = conflictCommand;
  if (!conflict?.command) return;
  appContext.settings.customShortcuts[conflict.command.id] = UNBOUND;
  assignShortcut(conflict.targetId, conflict.key);
  clearConflict();
}

function handleCancelConflict() {
  clearConflict();
}

function clearConflict() {
  conflictCommand = null;
  void tick().then(() => searchInputEl?.focus());
}

function handleConflictKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    handleCancelConflict();
    return;
  }
  if (e.key !== "Tab") return;
  const buttons = conflictPanel
    ? Array.from(conflictPanel.querySelectorAll<HTMLButtonElement>("button:not([disabled])"))
    : [];
  if (buttons.length === 0) return;
  const first = buttons[0];
  const last = buttons[buttons.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    e.stopPropagation();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    e.stopPropagation();
    first.focus();
  }
}

function stopRecording() {
  recordingCommandId = null;
  window.removeEventListener("keydown", handleRecordKey, { capture: true });
  shortcutManager.setEnabled(true);
}

function resetShortcut(commandId: string) {
  const def = shortcutManager.getDefinitions().find((d) => d.id === commandId);
  const defaultKey = def?.defaultKey;
  if (defaultKey) {
    const conflict = shortcutManager.findCommandByShortcut(defaultKey, commandId);
    if (conflict) {
      conflictCommand = { command: conflict, key: defaultKey, targetId: commandId };
      return;
    }
  }
  delete appContext.settings.customShortcuts[commandId];
  saveSettings();
}

const categories = $derived.by(() => {
  const grouped = shortcutManager.getShortcutsByCategory();
  const query = searchQuery.toLowerCase();
  return Array.from(grouped.entries())
    .map(
      ([category, defs]) =>
        [
          category,
          query.length < 1
            ? defs
            : defs.filter((def) => {
                const descriptionMatch = commandLabel(def).toLowerCase().includes(query);
                const categoryMatch = $t(def.category).toLowerCase().includes(query);
                const commandMatch = def.id.toLowerCase().includes(query);
                const shortcutMatch = shortcutManager.getShortcutDisplay(def.id).toLowerCase().includes(query);
                return descriptionMatch || categoryMatch || commandMatch || shortcutMatch;
              }),
        ] as [MessageKey, Command[]],
    )
    .filter(([, defs]) => defs.length > 0);
});

// Create a flat array for proper indexing with selectedIndex
const flatShortcuts = $derived(categories.flatMap(([, defs]) => defs));
</script>

<Modal bind:isOpen {onClose} width={MODAL_CONSTRAINTS.SEARCH_WIDTH}>
  {#snippet header()}
    <ModalSearchHeader
      title={$t("shortcuts.title")}
      icon={Keyboard}
      bind:searchValue={searchQuery}
      bind:inputRef={searchInputEl}
      focusDelay={CONFIG.UI_TIMING.FOCUS_IMMEDIATE_MS}
      searchPlaceholder={$t("shortcuts.placeholder")}
      {onClose}
      {onBack}
      onKeydown={nav.handleKeydown}
    />
  {/snippet}

  <div class="text-ui min-w-125 p-4 relative">
    {#if conflictCommand}
      {const conflict = $derived(conflictCommand)}
      <!-- fixed positioning so the overlay is always in the viewport,
                 regardless of scroll position within the shortcuts list -->
      <div class="fixed inset-0 z-50">
        <div
          class="absolute inset-0 bg-surface-backdrop"
          role="button"
          tabindex="-1"
          onclick={handleCancelConflict}
          onkeydown={(e) => e.key === "Enter" && handleCancelConflict()}
        ></div>
        <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            bind:this={conflictPanel}
            onkeydown={handleConflictKeydown}
            role="dialog"
            aria-modal="true"
            aria-label={$t("shortcuts.conflictTitle")}
            tabindex="-1"
            class="bg-bg-panel border-border-primary pointer-events-auto mx-4 w-96 rounded-lg border p-6 shadow-xl"
          >
            <h3 class="text-fg-default mb-4 text-base font-semibold">{$t("shortcuts.conflictTitle")}</h3>
            {#if conflict.command}
              {const other = $derived(conflict.command)}
              <p class="text-fg-muted mb-3 text-ui leading-relaxed">
                <span class="text-fg-default font-mono text-ui">{conflict.key}</span>
                {$t("shortcuts.alreadyAssigned")} <strong>{commandLabel(other)}</strong>.
              </p>
              <p class="text-fg-muted mb-5 text-ui leading-relaxed">
                {$t("shortcuts.reassignTo")}
                <strong
                  >{(() => {
                    const c = shortcutManager.getDefinitions().find((d) => d.id === conflict.targetId);
                    return c ? commandLabel(c) : "";
                  })()}</strong
                >?
              </p>
              <div class="flex justify-end gap-3">
                <button type="button" class="btn-base btn-secondary px-4 py-2" onclick={handleCancelConflict}>
                  {$t("shortcuts.cancel")}
                </button>
                <button type="button" class="btn-base px-4 py-2" onclick={handleReassign}>
                  {$t("shortcuts.reassign")}
                </button>
              </div>
            {:else}
              <p class="text-fg-muted mb-5 text-ui leading-relaxed">
                {$t("shortcuts.reservedKey", { key: conflict.key })}
              </p>
              <div class="flex justify-end gap-3">
                <button type="button" class="btn-base px-4 py-2" onclick={handleCancelConflict}>
                  {$t("common.ok")}
                </button>
              </div>
            {/if}
          </div>
        </div>
      </div>
    {/if}
    <div class="space-y-6">
      {#if categories.length > 0}
        {const globalIndex = $derived({ value: -1 })}
        {#each categories as [category, defs] (category)}
          <div>
            <h3
              class="text-ui text-accent-secondary border-t-accent-secondary mb-2 border-b pb-1 font-bold tracking-widest uppercase"
            >
              {$t(category)}
            </h3>
            <div class="flex flex-col gap-2">
              {#each defs as def (def.id)}
                {const currentIndex = $derived(++globalIndex.value)}
                {const isSelected = $derived(currentIndex === nav.selectedIndex)}
                <div
                  class={[
                    "list-row group flex items-center justify-between gap-3 rounded border transition-colors",
                    isSelected && "border-transparent",
                  ]}
                  data-selected={isSelected}
                  {@attach scrollIntoView(isSelected)}
                >
                  <button
                    type="button"
                    class="flex-1 text-left transition-colors outline-none"
                    onclick={() => startRecording(def.id)}
                  >
                    {commandLabel(def)}
                  </button>
                  <div class="flex items-center gap-2">
                    <button
                      type="button"
                      class={[
                        "row-chip min-w-25 rounded border px-3 py-1 text-center font-mono text-ui transition-all",
                        recordingCommandId === def.id && "animate-pulse row-chip--recording",
                      ]}
                      onclick={() => startRecording(def.id)}
                    >
                      {recordingCommandId === def.id
                        ? $t("shortcuts.pressKeys")
                        : shortcutManager.getShortcutDisplay(def.id)}
                    </button>
                    <span class="flex w-6 shrink-0 items-center justify-center">
                      {#if appContext.settings.customShortcuts[def.id]}
                        <button
                          type="button"
                          class="btn-icon btn-icon--accent"
                          onclick={() => resetShortcut(def.id)}
                          title={$t("shortcuts.resetToDefault")}
                        >
                          <RotateCcw size={14} />
                        </button>
                      {/if}
                    </span>
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/each}
      {:else if searchQuery.length >= 1}
        <div class="empty-state">
          {$t("shortcuts.noMatch")}
        </div>
      {:else}
        <div class="empty-state">
          <Keyboard size={48} class="mx-auto mb-2 opacity-30" />
          <div>{$t("shortcuts.none")}</div>
        </div>
      {/if}
    </div>
  </div>
</Modal>
