import { type Diagnostic, forceLinting, linter } from "@codemirror/lint";
import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { getTransientState } from "$lib/stores/editorCache";
import type { EditorTab } from "$lib/stores/editorTypes";
import { settingsState } from "$lib/stores/settingsState.svelte";
import { appContext } from "$lib/stores/state.svelte";
import type { LintDiagnostic } from "$lib/types/api";
import { callBackendSafe } from "$lib/utils/backend";
import { CONFIG } from "$lib/utils/config";
import { isMarkdownTab } from "$lib/utils/fileValidation";
import { markdownLintState, resetMarkdownLintState } from "$lib/utils/markdownLint.svelte";
import type { AppEditorView } from "../../global";

interface LintCacheEntry {
  content: string;
  filePath: string | undefined;
  diagnostics: LintDiagnostic[];
}

const lintCache = new Map<string, LintCacheEntry>();
// A failing lint re-runs after every typing pause, so only the first failure of
// a streak is reported; the next success re-arms it.
let lintFailedNotified = false;
// Each entry holds a full copy of a document, so keep only recent tabs.
const MAX_LINT_CACHE_ENTRIES = 20;
// Incremented when lint settings/config change; in-flight results from older
// generations must not repopulate the cache or badge.
let lintGeneration = 0;

function cacheLintResult(
  tabId: string,
  content: string,
  filePath: string | undefined,
  diagnostics: LintDiagnostic[],
): void {
  lintCache.delete(tabId);
  lintCache.set(tabId, { content, filePath, diagnostics });
  if (lintCache.size > MAX_LINT_CACHE_ENTRIES) {
    const oldest = lintCache.keys().next().value;
    if (oldest !== undefined) lintCache.delete(oldest);
  }
}

function isTabLintEnabled(tab: EditorTab): boolean {
  if (!isMarkdownTab(tab)) return false;
  if (tab.sizeBytes <= CONFIG.PERFORMANCE.LARGE_FILE_SIMPLE_MODE_BYTES) return true;
  return getTransientState(tab.id)?.forceFullFeatures ?? false;
}

export const markdownLintRefreshEffect = StateEffect.define<null>();

export function forceMarkdownRelintAll(views: readonly EditorView[]) {
  // Lint settings and the rumdl config apply to every tab, so no cached result
  // may survive a change; every open view re-runs against the same generation.
  lintGeneration++;
  lintCache.clear();
  for (const view of views) {
    view.dispatch({ effects: markdownLintRefreshEffect.of(null) });
    forceLinting(view);
  }
}

export function forceMarkdownRelint(view: EditorView) {
  forceMarkdownRelintAll([view]);
}

/** Drop cached diagnostics for a tab whose linter was removed. */
export function clearMarkdownLintForTab(tabId: string | undefined): void {
  if (!tabId) return;
  lintCache.delete(tabId);
  if (tabId === appContext.app.activeTabId) resetMarkdownLintState();
}

// Backend linters report 1-based columns measured in Unicode scalar values,
// while CodeMirror works in UTF-16 code units. Translate so diagnostics on
// lines containing astral characters (e.g. emoji) stay aligned.
export function columnToCodeUnits(text: string, column: number): number {
  let units = 0;
  let charsSeen = 0;
  for (const ch of text) {
    if (charsSeen >= column - 1) break;
    units += ch.length;
    charsSeen += 1;
  }
  return units;
}

function highestSeverity(diagnostics: { severity: string }[]): "error" | "warning" | "info" | "clean" {
  for (const d of diagnostics) {
    if (d.severity === "error") return "error";
  }
  for (const d of diagnostics) {
    if (d.severity === "warning") return "warning";
  }
  if (diagnostics.length > 0) return "info";
  return "clean";
}

function applyDiagnostics(view: EditorView, result: LintDiagnostic[]): Diagnostic[] {
  const tabId = (view as AppEditorView)._currentTabId;

  // The badge is window-wide, so only the focused tab may update it. A
  // background pane still gets its own editor markers.
  if (tabId !== undefined && tabId === appContext.app.activeTabId) {
    markdownLintState.diagnostics = result;
    markdownLintState.highestSeverity = highestSeverity(result);
    markdownLintState.issueCount = result.length;
  }

  const doc = view.state.doc;

  const diagnostics: Diagnostic[] = result.map((d) => {
    const startLine = doc.line(d.line);
    const endLine = doc.line(d.end_line);
    const from = startLine.from + columnToCodeUnits(startLine.text, d.column);
    const to = endLine.from + columnToCodeUnits(endLine.text, d.end_column);

    return {
      from,
      to,
      severity: d.severity,
      message: d.rule_name ? `${d.rule_name}: ${d.message}` : d.message,
      source: d.source,
    };
  });

  return diagnostics;
}

/** Point the badge at the focused tab: reuse its cached result while it still
 *  matches the buffer, otherwise clear until the linter runs. */
export function syncLintStateForTab(tabId: string | null): void {
  if (!tabId) {
    resetMarkdownLintState();
    return;
  }

  const tab = appContext.editor.tabs.find((t) => t.id === tabId);
  const cached = lintCache.get(tabId);
  if (
    !tab ||
    !cached ||
    !isTabLintEnabled(tab) ||
    cached.content !== tab.content ||
    cached.filePath !== (tab.path ?? undefined)
  ) {
    resetMarkdownLintState();
    return;
  }

  markdownLintState.diagnostics = cached.diagnostics;
  markdownLintState.issueCount = cached.diagnostics.length;
  markdownLintState.highestSeverity = highestSeverity(cached.diagnostics);
}

export async function lintMarkdownView(view: EditorView): Promise<Diagnostic[]> {
  const tabId = (view as AppEditorView)._currentTabId;
  if (!tabId) return [];

  const doc = view.state.doc;
  const content = doc.sliceString(0);
  const tab = appContext.editor.tabs.find((t) => t.id === tabId);
  const filePath = tab?.path ?? undefined;
  const generation = lintGeneration;

  const cached = lintCache.get(tabId);
  if (cached && cached.content === content && cached.filePath === filePath) {
    return applyDiagnostics(view, cached.diagnostics);
  }

  const result = await callBackendSafe(
    "lint_markdown",
    {
      content,
      filePath,
      harperEnabled: settingsState.harperEnabled,
      harperLinters: settingsState.harperLinters,
    },
    "Markdown:Lint",
    { showToast: !lintFailedNotified },
  );

  // The document, tab path, lint settings or large-file eligibility may have
  // changed while awaiting the backend; discard stale results.
  const currentTab = appContext.editor.tabs.find((t) => t.id === tabId);
  if (
    view.state.doc !== doc ||
    !currentTab ||
    !isTabLintEnabled(currentTab) ||
    (currentTab.path ?? undefined) !== filePath
  ) {
    return [];
  }
  if (generation !== lintGeneration) {
    const fresh = lintCache.get(tabId);
    if (fresh && fresh.content === content && fresh.filePath === filePath) {
      return applyDiagnostics(view, fresh.diagnostics);
    }
    return [];
  }
  lintFailedNotified = result === null;

  if (!result) {
    lintCache.delete(tabId);
    if (tabId === appContext.app.activeTabId) resetMarkdownLintState();
    return [];
  }

  cacheLintResult(tabId, content, filePath, result);

  return applyDiagnostics(view, result);
}

export const createMarkdownLinter = () => {
  return linter(lintMarkdownView, {
    delay: CONFIG.MARKDOWN_LINT.LINT_DELAY_MS,
    needsRefresh: (update) =>
      update.docChanged ||
      update.viewportChanged ||
      update.transactions.some((tx) => tx.effects.some((e) => e.is(markdownLintRefreshEffect))),
  });
};
