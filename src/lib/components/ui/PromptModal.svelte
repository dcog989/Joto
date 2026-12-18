<script lang="ts">
import { tick } from "svelte";
import Input from "$lib/components/ui/Input.svelte";
import Modal from "$lib/components/ui/Modal.svelte";
import { t } from "$lib/i18n";
import { dialogStore, resolvePrompt } from "$lib/stores/dialogStore.svelte";

let inputEl: HTMLInputElement | undefined = $state();
let inputValue = $state("");

$effect(() => {
  if (dialogStore.promptIsOpen) {
    inputValue = dialogStore.promptOptions.value || "";
    tick().then(() => {
      inputEl?.focus();
      inputEl?.select();
    });
  }
});

function handleConfirm() {
  resolvePrompt(inputValue);
}

function handleKeydown(e: KeyboardEvent) {
  if (e.isComposing) return;
  if (e.key === "Enter") {
    e.preventDefault();
    handleConfirm();
  }
}
</script>

<Modal isOpen={dialogStore.promptIsOpen} onClose={() => resolvePrompt(null)} zIndex={100} position="center">
  {#snippet header()}
    <span class="modal-title">{dialogStore.promptOptions.title}</span>
  {/snippet}

  <div class="flex flex-col gap-3 px-4 py-4">
    <div class="flex flex-col gap-1">
      {#if dialogStore.promptOptions.message}
        <label for="prompt-input" class="text-fg-default text-ui leading-relaxed"
          >{dialogStore.promptOptions.message}</label
        >
      {/if}
      <Input
        bind:ref={inputEl}
        id="prompt-input"
        bind:value={inputValue}
        onkeydown={handleKeydown}
        aria-label={dialogStore.promptOptions.message || $t("modal.promptInput")}
      />
    </div>
  </div>

  {#snippet footer()}
    <button type="button" class="btn-base btn-sm" onclick={handleConfirm}>
      {$t("common.ok")}
    </button>
    <button type="button" class="btn-base btn-sm btn-secondary" onclick={() => resolvePrompt(null)}>
      {$t("common.cancel")}
    </button>
  {/snippet}
</Modal>
