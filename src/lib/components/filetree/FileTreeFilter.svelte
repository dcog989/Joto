<script lang="ts">
import LoaderCircle from "lucide-svelte/icons/loader-circle";
import Search from "lucide-svelte/icons/search";
import TextSearch from "lucide-svelte/icons/text-search";
import X from "lucide-svelte/icons/x";
import { _ } from "svelte-i18n";

let {
  value = $bindable(""),
  loading = false,
  contentMode = $bindable(false),
}: {
  value?: string;
  loading?: boolean;
  contentMode?: boolean;
} = $props();
</script>

<div class="ft-filter border-border-secondary shrink-0 border-b">
  <span class="ft-filter-icon">
    {#if loading}
      <LoaderCircle size={14} class="animate-spin" />
    {:else}
      <Search size={14} />
    {/if}
  </span>
  <input
    type="text"
    class="ft-filter-input"
    bind:value
    placeholder={$_(contentMode ? "fileTree.contentFilterPlaceholder" : "fileTree.filterPlaceholder")}
    aria-label={$_(contentMode ? "fileTree.contentFilterPlaceholder" : "fileTree.filterPlaceholder")}
  >
  {#if value}
    <button
      type="button"
      class="btn-icon h-6 w-6 ft-filter-clear"
      aria-label={$_("fileTree.clearFilter")}
      title={$_("fileTree.clearFilter")}
      onclick={() => (value = "")}
    >
      <X size={14} />
    </button>
  {/if}
  <button
    type="button"
    class="btn-icon h-6 w-6 ft-filter-mode"
    aria-pressed={contentMode}
    aria-label={$_("fileTree.searchContents")}
    title={$_("fileTree.searchContents")}
    onclick={() => (contentMode = !contentMode)}
  >
    <TextSearch size={14} />
  </button>
</div>

<style>
.ft-filter {
  position: relative;
}

.ft-filter-icon {
  position: absolute;
  top: 50%;
  left: 0.75rem;
  transform: translateY(-50%);
  display: flex;
  color: var(--text-secondary);
  pointer-events: none;
}

.ft-filter-input {
  width: 100%;
  padding: 0.375rem 4rem 0.375rem 2.25rem;
  font-size: 0.8125rem;
  outline: none;
}

.ft-filter-input:focus-visible {
  outline: 2px solid var(--accent-primary);
  outline-offset: -2px;
}

.ft-filter-clear {
  position: absolute;
  top: 50%;
  right: 2rem;
  transform: translateY(-50%);
}

.ft-filter-mode {
  position: absolute;
  top: 50%;
  right: 0.5rem;
  transform: translateY(-50%);
}
</style>
