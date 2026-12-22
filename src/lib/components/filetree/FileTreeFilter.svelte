<script lang="ts">
import FileSearch from "lucide-svelte/icons/file-search";
import TextSearch from "lucide-svelte/icons/text-search";
import SearchInput from "$lib/components/ui/SearchInput.svelte";
import { t } from "$lib/i18n";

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
  <SearchInput
    bind:value
    {loading}
    placeholder={$t(contentMode ? "fileTree.contentFilterPlaceholder" : "fileTree.filterPlaceholder")}
    aria-label={$t(contentMode ? "fileTree.contentFilterPlaceholder" : "fileTree.filterPlaceholder")}
    clearLabel={$t("fileTree.clearFilter")}
    inputStyle="padding-right: 4rem"
  >
    {#snippet trailing()}
      <button
        type="button"
        class="btn-icon h-6 w-6"
        aria-pressed={contentMode}
        aria-label={$t(contentMode ? "fileTree.searchFileNames" : "fileTree.searchContents")}
        title={$t(contentMode ? "fileTree.searchFileNames" : "fileTree.searchContents")}
        onclick={() => (contentMode = !contentMode)}
      >
        {#if contentMode}
          <TextSearch size={14} />
        {:else}
          <FileSearch size={14} />
        {/if}
      </button>
    {/snippet}
  </SearchInput>
</div>
