<script lang="ts" generics="T extends string">
import ArrowDown from "lucide-svelte/icons/arrow-down";
import ArrowUp from "lucide-svelte/icons/arrow-up";
import { t } from "$lib/i18n";

let {
  value = $bindable(),
  options,
  direction,
  onToggleDirection,
  onValueChange,
  title,
}: {
  value: T;
  options: { value: T; label: string }[];
  direction: "asc" | "desc";
  onToggleDirection: () => void;
  onValueChange?: (value: T) => void;
  title?: string;
} = $props();
</script>

<div class="flex shrink-0 items-center gap-1">
  <select
    {value}
    class="w-auto"
    {title}
    onchange={(e) => {
      value = e.currentTarget.value as T;
      onValueChange?.(value);
    }}
  >
    {#each options as option (option.value)}
      <option value={option.value}>{option.label}</option>
    {/each}
  </select>
  <button
    type="button"
    onclick={onToggleDirection}
    class="btn-icon"
    title={direction === "asc" ? $t("common.sortAscending") : $t("common.sortDescending")}
  >
    {#if direction === "asc"}
      <ArrowUp size={16} />
    {:else}
      <ArrowDown size={16} />
    {/if}
  </button>
</div>
