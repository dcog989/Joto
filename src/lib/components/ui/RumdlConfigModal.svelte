<script lang="ts">
import ArrowLeft from "lucide-svelte/icons/arrow-left";
import Settings2 from "lucide-svelte/icons/settings-2";
import X from "lucide-svelte/icons/x";
import { untrack } from "svelte";
import Modal from "$lib/components/ui/Modal.svelte";
import { MODAL_CONSTRAINTS } from "$lib/config/modalSizes";
import { t } from "$lib/i18n";
import { confirmDialog } from "$lib/stores/dialogStore.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { showToast } from "$lib/stores/toastStore.svelte";
import { callBackend } from "$lib/utils/backend";
import { getAllEditorViews } from "$lib/utils/editorCommands";
import { AppError } from "$lib/utils/errorHandling";
import { forceMarkdownRelintAll } from "$lib/utils/markdownLintExtension.svelte";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onBack: () => void;
}

let { isOpen = $bindable(false), onClose, onBack }: Props = $props();

let busy = $state(false);
let loaded = $state(false);
let targetPath = $state("");
let exists = $state(false);
let loadedPath = $state<string | null>(null);
let content = $state("");
let hasChanges = $state(false);
let scope = $state<"project" | "user">("project");
let loadedScope: "project" | "user" = "project";
let loadedFilePath: string | null = null;
let loadGeneration = 0;

function activeTab() {
  return appContext.editor.tabs.find((t) => t.id === appContext.app.activeTabId);
}

$effect(() => {
  if (!isOpen) {
    loadGeneration++;
    return;
  }
  untrack(() => {
    scope = activeTab()?.path ? "project" : "user";
    void loadConfig();
  });
});

async function setScope(next: "project" | "user") {
  if (next === scope) return;
  if (!(await confirmDiscard())) return;
  scope = next;
  await loadConfig();
}

/** Unsaved edits would be lost by changing scope or closing; ask first. */
async function confirmDiscard(): Promise<boolean> {
  if (!hasChanges) return true;
  const result = await confirmDialog({
    title: $t("rumdlConfig.discardTitle"),
    message: $t("rumdlConfig.discardMessage"),
    saveLabel: undefined,
    discardLabel: $t("common.discard"),
  });
  return result === "discard";
}

async function requestClose() {
  if (await confirmDiscard()) onClose();
}

async function requestBack() {
  if (await confirmDiscard()) onBack();
}

async function loadConfig() {
  const generation = ++loadGeneration;
  const filePath = activeTab()?.path ?? null;
  const requestScope = scope;
  busy = true;
  loaded = false;
  hasChanges = false;
  targetPath = "";
  exists = false;
  loadedPath = null;
  content = "";
  try {
    const result = await callBackend(
      "read_rumdl_config",
      { filePath: filePath ?? undefined, target: requestScope },
      "Markdown:ReadRumdlConfig",
    );
    if (generation !== loadGeneration || !isOpen) return;
    targetPath = result.target_path;
    exists = result.exists;
    loadedPath = result.loaded_path;
    content = result.content;
    loadedScope = requestScope;
    loadedFilePath = filePath;
    loaded = true;
  } catch (err) {
    if (generation !== loadGeneration || !isOpen) return;
    AppError.handle("Markdown:ReadRumdlConfig", err, { showToast: true });
  } finally {
    if (generation === loadGeneration) busy = false;
  }
}

async function saveConfig() {
  if (busy || !loaded) return;
  busy = true;
  try {
    const written = await callBackend(
      "write_rumdl_config",
      { filePath: loadedFilePath ?? undefined, target: loadedScope, content },
      "Markdown:WriteRumdlConfig",
    );
    if (written === null) return;
    hasChanges = false;
    showToast("success", $t("rumdlConfig.saved", { path: written }));
    forceMarkdownRelintAll(getAllEditorViews());
    onClose();
  } catch (err) {
    AppError.handle("Markdown:WriteRumdlConfig", err, { showToast: true });
  } finally {
    busy = false;
  }
}
</script>

<Modal bind:isOpen onClose={requestClose} position="top" width={MODAL_CONSTRAINTS.SEARCH_WIDTH}>
  {#snippet header()}
    <div class="flex items-center gap-2">
      <button type="button" class="btn-icon outline-none" onclick={requestBack} aria-label={$t("common.back")}>
        <ArrowLeft size={16} />
      </button>
      <Settings2 size={16} class="text-accent-secondary" />
      <h2 class="modal-title">{$t("rumdlConfig.title")}</h2>
    </div>
    <button type="button" class="btn-icon outline-none" onclick={requestClose} aria-label={$t("common.close")}>
      <X size={16} />
    </button>
  {/snippet}

  <div class="flex flex-col gap-4 p-6">
    <div class="bg-bg-input border-border-secondary flex w-max items-center gap-1 rounded border p-1">
      <button
        type="button"
        class="btn-ghost px-3 py-1"
        aria-pressed={scope === "project"}
        onclick={() => setScope("project")}
        disabled={busy || !loaded}
      >
        {$t("rumdlConfig.scopeProject")}
      </button>
      <button
        type="button"
        class="btn-ghost px-3 py-1"
        aria-pressed={scope === "user"}
        onclick={() => setScope("user")}
        disabled={busy || !loaded}
      >
        {$t("rumdlConfig.scopeUser")}
      </button>
    </div>

    <div class="flex items-center gap-2">
      <span class="text-ui text-fg-muted shrink-0">{$t("rumdlConfig.targetLabel")}</span>
      <span
        class="bg-bg-panel border-border-secondary text-ui-sm text-fg-default min-w-0 flex-1 truncate rounded border px-2 py-1 font-mono"
      >
        {targetPath}
      </span>
    </div>

    {#if loaded && loadedPath && loadedPath !== targetPath}
      <p class="text-ui-sm text-fg-muted">
        {$t("rumdlConfig.currentlyLoaded", { path: loadedPath })}
      </p>
    {:else if loaded && !exists}
      <p class="text-ui-sm text-accent-secondary">
        {$t("rumdlConfig.willCreate")}
      </p>
    {/if}

    <textarea
      bind:value={content}
      oninput={() => (hasChanges = true)}
      onkeydown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          void saveConfig();
        }
      }}
      spellcheck="false"
      disabled={busy || !loaded}
      placeholder={$t("rumdlConfig.placeholder")}
      class="bg-bg-input text-fg-default text-ui font-mono w-full rounded border p-4 leading-relaxed outline-none disabled:opacity-50 rumdl-config-textarea"
    ></textarea>
  </div>

  {#snippet footer()}
    <button type="button" class="btn-base btn-sm whitespace-nowrap" onclick={requestClose} disabled={busy}>
      {$t("common.cancel")}
    </button>
    <button
      type="button"
      class="btn-base btn-sm btn-primary whitespace-nowrap"
      onclick={saveConfig}
      disabled={busy || !loaded || !hasChanges}
    >
      {$t("common.save")}
    </button>
  {/snippet}
</Modal>

<style>
.rumdl-config-textarea {
  field-sizing: content;
  min-height: 10rem;
}
</style>
