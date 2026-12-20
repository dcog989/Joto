<script lang="ts">
import Modal from "$lib/components/ui/Modal.svelte";
import { resolveDialog } from "$lib/stores/dialogStore.svelte";
import { appContext } from "$lib/stores/state.svelte";

const buttons = $derived.by(() => {
  const opts = appContext.ui.dialog.options;
  const result: { action: "save" | "discard" | "cancel"; label: string }[] = [];
  if (opts.saveLabel) result.push({ action: "save", label: opts.saveLabel });
  if (opts.discardLabel) result.push({ action: "discard", label: opts.discardLabel });
  if (opts.cancelLabel) result.push({ action: "cancel", label: opts.cancelLabel });
  return result;
});
</script>

<Modal
  isOpen={appContext.ui.dialog.isOpen}
  onClose={() => resolveDialog("cancel")}
  focusKey={appContext.ui.dialog.options}
  zIndex={200}
  position="center"
>
  {#snippet header()}
    <span class="modal-title">{appContext.ui.dialog.options.title}</span>
  {/snippet}

  <div class="text-fg-default whitespace-pre-line p-4 text-ui leading-relaxed">
    {appContext.ui.dialog.options.message}
  </div>

  {#snippet footer()}
    {#each buttons as { action, label }, i (action)}
      <button type="button" class={["btn-base btn-sm", i > 0 && "btn-secondary"]} onclick={() => resolveDialog(action)}>
        {label}
      </button>
    {/each}
  {/snippet}
</Modal>
