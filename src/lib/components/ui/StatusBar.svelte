<script lang="ts">
import Code from "lucide-svelte/icons/code";
import Copy from "lucide-svelte/icons/copy";
import FileText from "lucide-svelte/icons/file-text";
import Pilcrow from "lucide-svelte/icons/pilcrow";
import Space from "lucide-svelte/icons/space";
import TextAlignStart from "lucide-svelte/icons/text-align-start";
import TextWrap from "lucide-svelte/icons/text-wrap";
import { tooltip } from "$lib/actions/tooltip";
import MarkdownLintStatus from "$lib/components/ui/MarkdownLintStatus.svelte";
import { t } from "$lib/i18n";
import { togglePreferredExtension, updateTabFields } from "$lib/stores/editorStore.svelte";
import { toggleViewMode } from "$lib/stores/settingsState.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { showToast } from "$lib/stores/toastStore.svelte";
import { formatFileSize, isMarkdownTab } from "$lib/utils/fileValidation";
import { saveSettings } from "$lib/utils/settings";
import { formatNumber } from "$lib/utils/textMetrics";

let activeTab = $derived(appContext.editor.tabs.find((t) => t.id === appContext.app.activeTabId));

// Reactive totals pulled directly from pre-calculated state in the tab
let lineEnding = $derived(activeTab?.lineEnding || "LF");
let encoding = $derived(activeTab?.encoding || "UTF-8");
let sizeBytes = $derived(activeTab?.sizeBytes || 0);
let totalWords = $derived(activeTab?.wordCount || 0);
let wordCountPending = $derived(activeTab?.wordCountPending || false);
let totalChars = $derived(activeTab?.content.length || 0);
let totalLines = $derived(activeTab?.lineCount || 1);
let widestColumn = $derived(activeTab?.widestColumn || 0);

let path = $derived(activeTab?.path);
let tabId = $derived(activeTab?.id);

let textOpacity = $derived(appContext.settings.statusBarOpacity / 100);
let backgroundTransparency = $derived(`${100 - appContext.settings.statusBarOpacity}%`);
let fileSizeDisplay = $derived(formatFileSize(sizeBytes));

let fileType = $derived(isMarkdownTab(activeTab) ? "markdown" : "text");

// Markdown files can only be markdown, other text files (txt, css, cpp, py, ...)
// can only be text: only unsaved documents get the text/markdown toggle.
let canToggleFileType = $derived(!!tabId && !path);

function toggleFileType() {
  if (tabId) togglePreferredExtension(tabId);
}

function toggleLineEnding() {
  if (tabId) {
    const next = lineEnding === "LF" ? "CRLF" : "LF";
    // A saved tab must become dirty so the next save does not skip the write.
    updateTabFields(tabId, { lineEnding: next, ...(activeTab?.path ? { isDirty: true } : {}) });
  }
}

function toggleWhitespace() {
  appContext.settings.showWhitespace = !appContext.settings.showWhitespace;
  saveSettings();
}

function toggleWordWrap() {
  appContext.settings.wrapGuideColumn = appContext.settings.wrapGuideColumn < 0 ? 0 : -1;
  saveSettings();
}

async function copyAllStats() {
  if (!activeTab) return;

  const stats = [
    `${$t("statusBar.filePath")}: ${activeTab.path || $t("statusBar.unsaved")}`,
    `${$t("statusBar.fileSize")}: ${formatFileSize(sizeBytes)} (${sizeBytes.toLocaleString()} ${$t("statusBar.bytes")})`,
    `${$t("statusBar.totalLines")}: ${totalLines.toLocaleString()}`,
    `${$t("statusBar.widestColumn")}: ${widestColumn.toLocaleString()}`,
    `${$t("statusBar.totalCharacters")}: ${totalChars.toLocaleString()}`,
    `${$t("statusBar.totalWords")}: ${totalWords.toLocaleString()}`,
    `${$t("statusBar.lineEnding")}: ${lineEnding}`,
    `${$t("statusBar.encoding")}: ${encoding}`,
  ].join("\n");

  try {
    await navigator.clipboard.writeText(stats);
  } catch {
    showToast("error", $t("common.copyFailed"));
  }
}
</script>

<footer
  data-status-bar
  class="text-ui group pointer-events-auto absolute bottom-0 left-0 right-0 z-50 flex h-8 items-center justify-between overflow-hidden border-t px-3 whitespace-nowrap select-none"
  style:--status-bar-transparency={backgroundTransparency}
  style:--status-text-opacity={textOpacity}
>
  <button
    type="button"
    class="status-text text-fg-muted hover:text-fg-default hover-surface pointer-events-auto mr-2 flex shrink-0 items-center border-r pr-2 group-hover:opacity-100"
    onclick={copyAllStats}
    aria-label={$t("statusBar.copyAllStats")}
    {@attach tooltip($t("statusBar.copyAllStats"))}
  >
    <Copy size={14} />
  </button>

  <div class="flex w-full flex-1 items-center justify-between">
    <div class="status-text text-fg-muted pointer-events-auto flex shrink-0 items-center gap-2 group-hover:opacity-100">
      <div class="flex items-center gap-1" {@attach tooltip($t("statusBar.linePosition"))}>
        <span class="font-mono opacity-70">{$t("statusBar.ln")}</span>
        <span class="inline-block min-w-[3ch] text-right font-mono">{formatNumber(appContext.metrics.cursorLine)}</span>
        <span class="opacity-30">/</span>
        <span class="inline-block min-w-[3ch] text-left font-mono">{formatNumber(totalLines)}</span>
      </div>
      <span class="opacity-40">|</span>

      <div class="flex items-center gap-1" {@attach tooltip($t("statusBar.columnPosition"))}>
        <span class="font-mono opacity-70">{$t("statusBar.col")}</span>
        <span class="inline-block min-w-[3ch] text-right font-mono">{formatNumber(appContext.metrics.cursorCol)}</span>
        <span class="opacity-30">/</span>
        <span class="inline-block min-w-[3ch] text-left font-mono">
          {formatNumber(Math.max(appContext.metrics.currentLineLength, appContext.metrics.cursorCol))}
        </span>
      </div>
      <span class="opacity-40">|</span>

      <div class="flex items-center gap-1" {@attach tooltip($t("statusBar.charPosition"))}>
        <span class="font-mono opacity-70">{$t("statusBar.char")}</span>
        <span class="inline-block min-w-[4ch] text-right font-mono"
          >{formatNumber(appContext.metrics.cursorOffset)}</span
        >
        <span class="opacity-30">/</span>
        <span class="inline-block min-w-[4ch] text-left font-mono">{formatNumber(totalChars)}</span>
      </div>
      <span class="opacity-40">|</span>

      <div class="flex items-center gap-1" {@attach tooltip($t("statusBar.wordPosition"))}>
        <span class="font-mono opacity-70">{$t("statusBar.word")}</span>
        <span class="inline-block min-w-[3ch] text-right font-mono"
          >{formatNumber(appContext.metrics.currentWordIndex)}</span
        >
        <span class="opacity-30">/</span>
        <span class="inline-block min-w-[3ch] text-left font-mono {wordCountPending ? "opacity-50" : ""}"
          >{formatNumber(totalWords)}</span
        >
      </div>

      <span class="opacity-40">|</span>

      <div class="flex items-center gap-1" {@attach tooltip($t("statusBar.fileSize"))}>
        <span class="inline-block min-w-[7ch] text-right font-mono">{fileSizeDisplay}</span>
      </div>

      {#if appContext.metrics.selectedChars > 0}
        <span class="opacity-40">|</span>

        <span class="inline-block whitespace-nowrap" {@attach tooltip($t("statusBar.selectionStatsTooltip"))}>
          {#if appContext.metrics.selectedLines > 1}
            {$t("statusBar.selectionStats", {
              lines: appContext.metrics.selectedLines,
              chars: appContext.metrics.selectedChars,
            })}
          {:else}
            {$t("statusBar.selectionChars", { chars: appContext.metrics.selectedChars })}
          {/if}
        </span>
      {/if}
    </div>

    <div class="status-text text-fg-muted pointer-events-auto flex shrink-0 items-center gap-2 group-hover:opacity-100">
      <span class="opacity-40">|</span>

      {#if fileType === "markdown"}
        <MarkdownLintStatus />
        <span class="opacity-40">|</span>
      {/if}

      <button
        type="button"
        class="hover:text-fg-default hover-surface rounded px-1 transition-colors"
        onclick={toggleLineEnding}
        {@attach tooltip($t(lineEnding === "LF" ? "statusBar.switchToCRLF" : "statusBar.switchToLF"))}
      >
        {lineEnding}
      </button>

      <span class="cursor-default opacity-70" {@attach tooltip($t("statusBar.fileEncoding"))}>
        {encoding}
      </span>
      <span class="opacity-40">|</span>

      <button
        type="button"
        class="hover:text-fg-default hover-surface flex items-center rounded px-1 transition-colors {appContext.settings
          .showWhitespace
          ? "text-accent-secondary"
          : "text-inherit"}"
        onclick={toggleWhitespace}
        aria-label={$t(appContext.settings.showWhitespace ? "command.hideWhitespace" : "command.showWhitespace")}
        {@attach tooltip($t(appContext.settings.showWhitespace ? "command.hideWhitespace" : "command.showWhitespace"))}
      >
        {#if appContext.settings.showWhitespace}
          <Pilcrow size={14} />
        {:else}
          <Space size={14} />
        {/if}
      </button>

      <button
        type="button"
        class="hover:text-fg-default hover-surface flex items-center gap-1 rounded px-1 transition-colors {appContext
          .settings.wrapGuideColumn >= 0
          ? "text-accent-secondary"
          : "text-inherit"}"
        onclick={toggleWordWrap}
        {@attach tooltip(
          $t(appContext.settings.wrapGuideColumn >= 0 ? "statusBar.switchWordWrapOff" : "statusBar.switchWordWrapOn"),
        )}
      >
        {#if appContext.settings.wrapGuideColumn >= 0}
          <TextWrap size={14} />
        {:else}
          <TextAlignStart size={14} />
        {/if}
      </button>

      {#if fileType === "markdown"}
        <button
          type="button"
          class="hover:text-fg-default hover-surface flex items-center rounded px-1 transition-colors {appContext
            .settings.viewMode === "rendered"
            ? "text-accent-secondary"
            : "text-inherit"}"
          onclick={toggleViewMode}
          {@attach tooltip(
            $t(
              appContext.settings.viewMode === "rendered" ? "command.switchToRawMode" : "command.switchToRenderedMode",
            ),
          )}
        >
          {#if appContext.settings.viewMode === "rendered"}
            <FileText size={14} />
          {:else}
            <Code size={14} />
          {/if}
        </button>
      {/if}

      {#if canToggleFileType}
        <button
          type="button"
          class="text-accent-secondary hover:text-accent-secondary hover-surface flex items-center rounded px-1 transition-colors"
          onclick={toggleFileType}
          {@attach tooltip(
            $t(fileType === "markdown" ? "command.switchToTextFileType" : "command.switchToMarkdownFileType"),
          )}
        >
          <span class="w-5 text-center font-bold">{fileType === "markdown" ? "M" : "T"}</span>
        </button>
      {:else}
        <span
          class="flex cursor-default items-center px-1 opacity-70"
          {@attach tooltip($t(fileType === "markdown" ? "statusBar.markdownFileType" : "statusBar.textFileType"))}
        >
          <span class="w-5 text-center font-bold">{fileType === "markdown" ? "M" : "T"}</span>
        </span>
      {/if}
    </div>
  </div>
</footer>

<style>
/* Background fade reads the transparency from the footer's inline custom
   property. Keeping the value in CSS rather than inline lets the hover rule win
   on specificity, so no !important is needed.
   No background transition: a WebKitGTK fade over the editor flickers on hover
   entry/exit (same finding as the TabButton close button). */
footer {
  background-color: color-mix(in srgb, var(--surface-2), transparent var(--status-bar-transparency));
}

footer:hover {
  background-color: var(--surface-2);
}

/* Fades the stats; `group-hover:opacity-100` (higher specificity) restores full alpha. */
.status-text {
  opacity: var(--status-text-opacity);
}
</style>
