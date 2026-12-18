<script lang="ts">
import FileText from "lucide-svelte/icons/file-text";
import FlipHorizontal from "lucide-svelte/icons/flip-horizontal";
import FlipVertical from "lucide-svelte/icons/flip-vertical";
import X from "lucide-svelte/icons/x";
import { onDestroy, tick } from "svelte";
import { tooltip } from "$lib/actions/tooltip";
import CustomScrollbar from "$lib/components/ui/CustomScrollbar.svelte";
import Logo from "$lib/components/ui/Logo.svelte";
import { t } from "$lib/i18n";
import { getTransientState, updateTransientState } from "$lib/stores/editorStore.svelte";
import { toggleOrientation, toggleSplitView } from "$lib/stores/settingsState.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { CONFIG } from "$lib/utils/config";
import { decodeHref, navigateToPath } from "$lib/utils/fileDialogs";
import { isMarkdownTab } from "$lib/utils/fileValidation";
import { renderMermaidDiagrams } from "$lib/utils/mermaidRenderer";
import { PreviewRenderer } from "$lib/utils/previewRenderer.svelte";
import { scrollSync } from "$lib/utils/scrollSync.svelte";
import { highlightCodeBlocks } from "$lib/utils/syntaxHighlightRenderer";

let { tabId }: { tabId: string } = $props();
let container = $state<HTMLDivElement>();
let previewHtmlWasEmpty = true;

const MIN_PREVIEW_FONT_SIZE_PX = 10;
const MAX_PREVIEW_FONT_SIZE_PX = 32;
const DEFAULT_PREVIEW_FONT_SIZE_PX = 16;

// Bounds match the previewFontSize setting. A hand-edited settings file can
// hold 0 or NaN here, which hides all text.
let previewFontSize = $derived.by(() => {
  const size = appContext.settings.previewFontSize;
  if (!Number.isFinite(size)) return DEFAULT_PREVIEW_FONT_SIZE_PX;
  return Math.min(MAX_PREVIEW_FONT_SIZE_PX, Math.max(MIN_PREVIEW_FONT_SIZE_PX, size));
});

const renderer = new PreviewRenderer({
  onContentRendered: () => {
    if (!container) return;
    scrollSync.registerPreview(container);
    // Rebuild the line map after the Svelte flush so it reflects the new
    // tab's DOM (a synchronous build here would still read the previous
    // tab's rendered content, producing a mixed/stale map).
    void tick().then(() => scrollSync.updateMap());
  },
  onRenderSettled: () => {
    scrollSync.endTabSwitch(CONFIG.PERFORMANCE.TAB_SWITCH_SCROLL_SUPPRESS_MS);
  },
});

let activeTab = $derived(appContext.editor.tabs.find((t) => t.id === tabId));

let tabPath = $derived(activeTab?.path);
let tabContent = $derived(activeTab?.content || "");

let isMarkdown = $derived(isMarkdownTab(activeTab));
let isLargeFile = $derived((activeTab?.sizeBytes ?? 0) > CONFIG.PERFORMANCE.LARGE_FILE_SIMPLE_MODE_BYTES);
let flavor = $derived(appContext.settings.markdownFlavor);
let theme = $derived(appContext.settings.theme);

$effect(() => {
  // Capture the outgoing tab's preview position before its content is reset,
  // using the still-rendered html so placeholder/clamp resets are never saved.
  const previousTabId = renderer.lastTabId;
  const isSwitching = previousTabId !== "" && previousTabId !== tabId;
  if (isSwitching) {
    scrollSync.beginTabSwitch();
    if (container && renderer.htmlContent) {
      updateTransientState(previousTabId, { previewScrollTop: container.scrollTop });
    }
  }
  renderer.onTabSwitch(tabId);
});

$effect(() => {
  const content = tabContent;
  const currentFlavor = flavor;

  if (!isMarkdown) {
    // No preview is rendered for non-markdown tabs, so nothing will call
    // endTabSwitch; resume syncing now that the switch has settled.
    scrollSync.endTabSwitch(0);
    return;
  }
  if (isLargeFile) {
    // Same as a non-markdown tab: no render will settle the tab switch.
    scrollSync.endTabSwitch(0);
    return;
  }
  if (
    content === renderer.lastRendered &&
    currentFlavor === renderer.lastFlavor &&
    (tabPath ?? null) === (renderer.lastPath ?? null) &&
    theme === renderer.lastTheme &&
    renderer.htmlContent
  ) {
    return;
  }

  return renderer.scheduleRender(content, currentFlavor, tabPath, theme);
});

// Restore the preview's saved scroll position only when htmlContent goes from
// empty to populated — i.e. a fresh render after a tab switch (onTabSwitch
// resets htmlContent to ''). Same-tab re-renders keep the browser's pixel
// offset and must not be touched.
$effect(() => {
  const html = renderer.htmlContent;
  const isFreshRender = previewHtmlWasEmpty && !!html;
  previewHtmlWasEmpty = !html;
  if (!isFreshRender || !container) return;
  const saved = getTransientState(tabId)?.previewScrollTop ?? 0;
  if (saved <= 0) return;
  void container.scrollHeight; // force layout so the scroll assignment sticks
  container.scrollTop = saved;
});

onDestroy(() => {
  if (container) scrollSync.unregisterPreview(container);
  renderer.cleanup();
});

function applyPreviewHtml(node: HTMLElement, content: string) {
  node.innerHTML = content;
  void Promise.allSettled([renderMermaidDiagrams(node), highlightCodeBlocks(node)]).then(() => {
    if (!node.isConnected) return;
    // Diagrams and highlighted blocks can change row heights after the initial
    // post-flush map build, so rebuild once they have settled.
    scrollSync.updateMap();
  });
}

interface InjectHtmlParam {
  html: string;
  revision: number;
}

function injectHtml(node: HTMLElement, param: InjectHtmlParam) {
  applyPreviewHtml(node, param.html);
  return {
    update(next: InjectHtmlParam) {
      applyPreviewHtml(node, next.html);
    },
  };
}
</script>

<div class="bg-bg-preview group/preview relative h-full w-full border-l">
  <div class="absolute top-2 right-2 z-20 flex gap-1">
    <button
      type="button"
      class="btn-base p-2 shadow-lg opacity-30 hover:opacity-100 group-hover/preview:opacity-100"
      onclick={() => toggleOrientation()}
      use:tooltip={appContext.settings.splitOrientation === "vertical"
        ? $t("preview.switchHorizontal")
        : $t("preview.switchVertical")}
    >
      {#if appContext.settings.splitOrientation === "vertical"}
        <FlipVertical size={16} />
      {:else}
        <FlipHorizontal size={16} />
      {/if}
    </button>
    <button
      type="button"
      class="btn-base p-2 shadow-lg opacity-30 hover:opacity-100 group-hover/preview:opacity-100"
      onclick={() => toggleSplitView()}
      use:tooltip={$t("preview.closePreview")}
    >
      <X size={16} />
    </button>
  </div>

  <div
    bind:this={container}
    id="active-preview-container"
    onclick={(e) => {
      const a = (e.target as HTMLElement).closest("a");
      if (a) {
        e.preventDefault();
        const href = a.getAttribute("href") || "";
        if (href.startsWith("#")) {
          const id = decodeHref(href.slice(1));
          container?.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
          return;
        }
        navigateToPath(href);
      }
    }}
    role="none"
    class="preview-root no-scrollbar bg-bg-preview relative z-0 h-full w-full max-w-none overflow-y-auto p-8 pb-40"
    style="font-family: {appContext.settings.previewFontFamily}; font-size: {previewFontSize}px;"
    spellcheck="false"
  >
    {#if !isMarkdown}
      <div
        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center opacity-40 select-none"
      >
        <FileText size={64} class="mb-4" />
        <p>{$t("preview.notAvailable")}</p>
      </div>
    {:else if isLargeFile}
      <div
        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center opacity-40 select-none"
      >
        <FileText size={64} class="mb-4" />
        <p>{$t("preview.largeFile")}</p>
      </div>
    {:else if renderer.htmlContent}
      <div
        class="display-contents"
        use:injectHtml={{ html: renderer.htmlContent, revision: renderer.renderRevision }}
      ></div>
    {:else if !renderer.isRendering && !renderer.renderError}
      <div class="absolute inset-0 flex flex-col items-center justify-center opacity-20">
        <Logo class="mb-4 h-24 w-24 grayscale" />
        <h1 class="text-ui-xlg font-bold">{$t("app.name")}</h1>
      </div>
    {/if}
  </div>

  {#if isMarkdown && !isLargeFile}
    {#if renderer.showSpinner || (renderer.isRendering && !renderer.htmlContent)}
      <div class="bg-bg-preview absolute inset-0 z-10 flex items-center justify-center">
        <div class="flex flex-col items-center gap-2 opacity-50">
          <div
            class="h-8 w-8 animate-spin rounded-full border-4 border-border-secondary border-t-accent-secondary"
          ></div>
          <div class="text-ui">{$t("preview.rendering")}</div>
        </div>
      </div>
    {/if}
    {#if renderer.renderError}
      <div class="bg-bg-preview absolute inset-0 z-10 flex flex-col items-center justify-center px-8">
        <div class="text-danger text-center text-ui opacity-60">{renderer.renderError}</div>
      </div>
    {/if}
  {/if}

  {#if container && isMarkdown}
    <CustomScrollbar viewport={container} />
  {/if}
</div>
