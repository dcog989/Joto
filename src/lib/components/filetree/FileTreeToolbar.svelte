<script lang="ts">
import Eye from "lucide-svelte/icons/eye";
import EyeOff from "lucide-svelte/icons/eye-off";
import FileText from "lucide-svelte/icons/file-text";
import Files from "lucide-svelte/icons/files";
import FoldVertical from "lucide-svelte/icons/fold-vertical";
import FolderTree from "lucide-svelte/icons/folder-tree";
import List from "lucide-svelte/icons/list";
import ListCollapse from "lucide-svelte/icons/list-collapse";
import Lock from "lucide-svelte/icons/lock";
import LockOpen from "lucide-svelte/icons/lock-open";
import RefreshCw from "lucide-svelte/icons/refresh-cw";
import UnfoldVertical from "lucide-svelte/icons/unfold-vertical";
import { tooltip } from "$lib/actions/tooltip";
import { t } from "$lib/i18n";
import {
  fileTreeStore,
  hasExpandedBelowRoot,
  refreshTree,
  toggleExpandAll,
  toggleHiddenFiles,
  toggleMarkdownOnly,
} from "$lib/stores/fileTreeStore.svelte";
import {
  settingsState,
  toggleFileTree,
  toggleFileTreeCollapseSiblings,
  toggleFileTreeLocked,
} from "$lib/stores/settingsState.svelte";
import { saveSettings } from "$lib/utils/settings";

function handleLockToggle() {
  toggleFileTreeLocked();
  if (settingsState.fileTreeLocked) {
    settingsState.fileTreeLockedRoot = fileTreeStore.root;
  } else {
    settingsState.fileTreeLockedRoot = "";
  }
  saveSettings();
}

/** Collapse when anything is open below the root, otherwise open the first level. */
let expandToggled = $derived(hasExpandedBelowRoot());
</script>

<div class="border-border-secondary flex h-8 shrink-0 items-center gap-1 border-b pl-2 pr-1">
  <div class="text-fg-muted flex shrink-0 items-center">
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-pressed={settingsState.fileTreeShowHidden}
      {@attach tooltip($t(settingsState.fileTreeShowHidden ? "fileTree.hideHidden" : "fileTree.showHidden"))}
      onclick={() => {
        toggleHiddenFiles();
        saveSettings();
      }}
    >
      {#if settingsState.fileTreeShowHidden}
        <Eye size={14} />
      {:else}
        <EyeOff size={14} />
      {/if}
    </button>
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-pressed={settingsState.fileTreeShowMarkdownOnly}
      {@attach tooltip(
        $t(settingsState.fileTreeShowMarkdownOnly ? "fileTree.showAllFiles" : "fileTree.showMarkdownOnly"),
      )}
      onclick={() => {
        toggleMarkdownOnly();
        saveSettings();
      }}
    >
      {#if settingsState.fileTreeShowMarkdownOnly}
        <FileText size={14} />
      {:else}
        <Files size={14} />
      {/if}
    </button>
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-pressed={settingsState.fileTreeLocked}
      aria-label={$t(settingsState.fileTreeLocked ? "fileTree.unlockTree" : "fileTree.lockTree")}
      {@attach tooltip($t(settingsState.fileTreeLocked ? "fileTree.unlockTree" : "fileTree.lockTree"))}
      onclick={handleLockToggle}
    >
      {#if settingsState.fileTreeLocked}
        <Lock size={14} />
      {:else}
        <LockOpen size={14} />
      {/if}
    </button>
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-label={$t(expandToggled ? "fileTree.collapseAll" : "fileTree.expandLevel")}
      {@attach tooltip($t(expandToggled ? "fileTree.collapseAll" : "fileTree.expandLevel"))}
      onclick={toggleExpandAll}
    >
      {#if expandToggled}
        <FoldVertical size={14} />
      {:else}
        <UnfoldVertical size={14} />
      {/if}
    </button>
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-pressed={settingsState.fileTreeCollapseSiblings}
      aria-label={$t(
        settingsState.fileTreeCollapseSiblings ? "fileTree.keepSiblingsOpen" : "fileTree.collapseSiblings",
      )}
      {@attach tooltip(
        $t(settingsState.fileTreeCollapseSiblings ? "fileTree.keepSiblingsOpen" : "fileTree.collapseSiblings"),
      )}
      onclick={() => {
        toggleFileTreeCollapseSiblings();
        saveSettings();
      }}
    >
      {#if settingsState.fileTreeCollapseSiblings}
        <ListCollapse size={14} />
      {:else}
        <List size={14} />
      {/if}
    </button>
    <button
      type="button"
      class={["btn-icon h-6 w-6", fileTreeStore.refreshing && "pointer-events-none"]}
      {@attach tooltip($t("fileTree.refresh"))}
      onclick={() => void refreshTree()}
    >
      <span class={["flex", fileTreeStore.refreshing && "animate-spin"]}>
        <RefreshCw size={14} />
      </span>
    </button>
  </div>
  <div class="text-fg-muted ml-auto flex shrink-0 items-center">
    <button
      type="button"
      class="btn-icon h-6 w-6"
      aria-pressed={true}
      {@attach tooltip($t("tabBar.hideFileTree"))}
      onclick={() => {
        toggleFileTree();
        saveSettings();
      }}
    >
      <FolderTree size={14} />
    </button>
  </div>
</div>
