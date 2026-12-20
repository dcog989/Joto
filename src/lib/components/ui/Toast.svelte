<script lang="ts">
import CircleAlert from "lucide-svelte/icons/circle-alert";
import CircleCheckBig from "lucide-svelte/icons/circle-check-big";
import CircleX from "lucide-svelte/icons/circle-x";
import Info from "lucide-svelte/icons/info";
import X from "lucide-svelte/icons/x";
import { onMount } from "svelte";
import { fly } from "svelte/transition";
import { t } from "$lib/i18n";
import { appContext } from "$lib/stores/state.svelte";
import { dismissToast, type ToastType } from "$lib/stores/toastStore.svelte";

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function getIcon(type: string) {
  switch (type) {
    case "success":
      return CircleCheckBig;
    case "error":
      return CircleX;
    case "warning":
      return CircleAlert;
    default:
      return Info;
  }
}

const TOAST_COLORS: Record<ToastType, { border: string; icon: string }> = {
  success: { border: "border-l-success", icon: "text-success" },
  error: { border: "border-l-danger", icon: "text-danger" },
  warning: { border: "border-l-accent-secondary", icon: "text-accent-secondary" },
  info: { border: "border-l-accent-link", icon: "text-accent-link" },
};

function startDismissal(id: string, duration: number) {
  if (timers.has(id)) return;
  const timer = setTimeout(() => {
    timers.delete(id);
    dismissToast(id);
  }, duration);
  timers.set(id, timer);
}

$effect(() => {
  const toasts = appContext.ui.toast.toasts;
  const liveIds = new Set(toasts.map((toast) => toast.id));
  for (const [id, timer] of timers) {
    if (!liveIds.has(id)) {
      clearTimeout(timer);
      timers.delete(id);
    }
  }
  for (const toast of toasts) {
    if (toast.duration > 0) startDismissal(toast.id, toast.duration);
  }
});

onMount(() => {
  return () => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
});
</script>

<div class="pointer-events-none fixed top-8 right-8 z-9999 flex flex-col gap-2">
  {#each appContext.ui.toast.toasts as toast (toast.id)}
    {const Icon = $derived(getIcon(toast.type))}
    {const colors = $derived(TOAST_COLORS[toast.type])}

    <div
      class="pointer-events-auto max-w-100 min-w-75"
      transition:fly={{ y: -20, duration: 200 }}
      role="alert"
      aria-live="polite"
    >
      <div
        class="bg-bg-panel text-fg-default flex items-center gap-3 rounded-lg border border-l-3 px-4 py-3 shadow-lg {colors.border}"
      >
        <Icon size={16} class="shrink-0 {colors.icon}" />
        <span class="flex-1 text-ui leading-snug">{toast.message}</span>
        {#if toast.action}
          <button
            type="button"
            class="btn-ghost btn-ghost--link btn-sm"
            onclick={() => {
              toast.action?.onClick();
              dismissToast(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        {/if}
        <button
          type="button"
          class="btn-icon shrink-0"
          onclick={() => dismissToast(toast.id)}
          aria-label={$t("common.dismiss")}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  {/each}
</div>
