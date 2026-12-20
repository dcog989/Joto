<script lang="ts">
import Type from "lucide-svelte/icons/type";
import { tick, untrack } from "svelte";
import { listFontFamilies } from "$lib/commands/fonts";
import Modal from "$lib/components/ui/Modal.svelte";
import ModalSearchHeader from "$lib/components/ui/ModalSearchHeader.svelte";
import { t } from "$lib/i18n";
import { createListNavigation } from "$lib/utils/listNavigation.svelte";
import { scrollIntoView } from "$lib/utils/modalUtils";

let {
  isOpen = $bindable(false),
  onSelect,
  onClose = () => {},
}: {
  isOpen: boolean;
  onSelect: (family: string) => void;
  onClose?: () => void;
} = $props();

let query = $state("");
let inputRef = $state<HTMLInputElement>();
let families = $state<string[]>([]);
let loading = $state(false);
let loaded = $state(false);

let filtered = $derived(
  query.trim() ? families.filter((family) => family.toLowerCase().includes(query.trim().toLowerCase())) : families,
);

const nav = createListNavigation(
  () => filtered.length,
  (index) => select(filtered[index]),
);

$effect(() => {
  void query;
  nav.reset();
});

$effect(() => {
  if (!isOpen) return;
  query = "";
  nav.reset();
  // Scan once per session: opening the picker repeatedly should not re-read
  // every font directory.
  if (!untrack(() => loaded) && !untrack(() => loading)) {
    loading = true;
    void listFontFamilies()
      .then((list) => {
        if (list === null) return;
        families = list;
        loaded = true;
      })
      .finally(() => {
        loading = false;
      });
  }
  tick().then(() => inputRef?.focus());
});

/** Quote the family so names such as `Fira Code` stay one CSS token. */
function familyCss(family: string): string {
  return `"${family.replaceAll('"', "")}"`;
}

function close() {
  isOpen = false;
  onClose();
}

function select(family: string | undefined) {
  if (!family) return;
  onSelect(family);
  close();
}
</script>

<Modal bind:isOpen onClose={close}>
  {#snippet header()}
    <ModalSearchHeader
      title={$t("settings.fontFamily")}
      icon={Type}
      bind:searchValue={query}
      bind:inputRef
      searchPlaceholder={$t("settings.fontSearchPlaceholder")}
      onClose={close}
      onKeydown={(e) => nav.handleKeydown(e)}
    />
  {/snippet}

  <div class="p-4">
    {#if loaded}
      {#if filtered.length > 0}
        <div class="flex flex-col gap-2">
          {#each filtered as family, index (family)}
            {const isSelected = $derived(index === nav.selectedIndex)}
            <button
              type="button"
              class="list-row rounded border text-left transition-colors outline-none"
              data-selected={isSelected}
              style:font-family={familyCss(family)}
              {@attach scrollIntoView(isSelected)}
              onclick={() => select(family)}
            >
              <span class="text-ui truncate">{family}</span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="empty-state">{$t("settings.noFonts")}</div>
      {/if}
    {/if}
  </div>
</Modal>
