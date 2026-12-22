<script lang="ts">
import LoaderCircle from "lucide-svelte/icons/loader-circle";
import Search from "lucide-svelte/icons/search";
import X from "lucide-svelte/icons/x";
import type { Snippet } from "svelte";
import type { HTMLInputAttributes } from "svelte/elements";
import Input from "./Input.svelte";

let {
  value = $bindable(""),
  ref = $bindable(),
  loading = false,
  focusDelay,
  clearLabel,
  inputStyle = "",
  class: className = "",
  trailing,
  ...rest
}: HTMLInputAttributes & {
  ref?: HTMLInputElement;
  loading?: boolean;
  focusDelay?: number;
  /** Given only where clearing the query is wanted; the button renders otherwise not. */
  clearLabel?: string;
  inputStyle?: string;
  trailing?: Snippet;
} = $props();

const fieldStyle = $derived(`padding-left: 1.75rem${inputStyle ? `; ${inputStyle}` : ""}`);
</script>

<div class="relative w-full">
  <span class="input-leading-icon">
    {#if loading}
      <LoaderCircle size={14} class="animate-spin" />
    {:else}
      <Search size={14} />
    {/if}
  </span>
  <Input bind:ref bind:value type="text" class={className} {focusDelay} style={fieldStyle} {...rest} />
  <div class="search-input-actions">
    {#if clearLabel && value}
      <button
        type="button"
        class="btn-icon h-6 w-6"
        aria-label={clearLabel}
        title={clearLabel}
        onclick={() => (value = "")}
      >
        <X size={14} />
      </button>
    {/if}
    {@render trailing?.()}
  </div>
</div>

<style>
.search-input-actions {
  position: absolute;
  /* Stay inside the input's 1px border so active button backgrounds never cover it. */
  top: 1px;
  right: 0.25rem;
  bottom: 1px;
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.search-input-actions :global(.btn-icon) {
  max-height: 100%;
}
</style>
