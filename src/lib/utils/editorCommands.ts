import { redo, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { translate } from "$lib/i18n";
import { appState } from "$lib/stores/appState.svelte";
import { promptDialog } from "$lib/stores/dialogStore.svelte";

const editorInstances = new Map<string, EditorView>();

/** Callers waiting for a tab's editor to mount, resolved by registration. */
const editorWaiters = new Map<string, Set<(view: EditorView | undefined) => void>>();

export function registerEditorInstance(tabId: string, view: EditorView): void {
  editorInstances.set(tabId, view);
  const waiters = editorWaiters.get(tabId);
  if (!waiters) return;
  editorWaiters.delete(tabId);
  for (const resolve of waiters) resolve(view);
}

export function unregisterEditorInstance(tabId: string, view?: EditorView): void {
  // A pane can be re-created with the same tab id while the old instance's
  // cleanup is still running; never delete the newer registration.
  if (view && editorInstances.get(tabId) !== view) return;
  editorInstances.delete(tabId);
  // A closed pane must not leave a waiter pending forever.
  const waiters = editorWaiters.get(tabId);
  editorWaiters.delete(tabId);
  if (waiters) for (const resolve of waiters) resolve(undefined);
}

export function getEditorInstance(tabId: string): EditorView | undefined {
  return editorInstances.get(tabId);
}

/** Every live editor view, including both panes in split view. */
export function getAllEditorViews(): EditorView[] {
  return Array.from(editorInstances.values()).filter((view) => view.dom.isConnected);
}

/**
 * Resolves with the editor view for `tabId` once it is registered, so callers
 * need no frame guessing. Resolves undefined if the pane is torn down first.
 */
export function whenEditorInstance(tabId: string): Promise<EditorView | undefined> {
  const existing = editorInstances.get(tabId);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const waiters = editorWaiters.get(tabId) ?? new Set<(view: EditorView | undefined) => void>();
    waiters.add(resolve);
    editorWaiters.set(tabId, waiters);
  });
}

export async function promptGoToLine(view: EditorView): Promise<boolean> {
  const doc = view.state.doc;
  const lineCount = doc.lines;
  const currentLine = doc.lineAt(view.state.selection.main.head).number;

  const input = await promptDialog({
    title: translate("editor.gotoLineTitle"),
    message: translate("editor.gotoLineMessage", { total: lineCount }),
    value: String(currentLine),
  });
  if (input === null) return false;

  const lineNo = Math.round(Number(input.trim()));
  if (!Number.isFinite(lineNo) || lineNo < 1 || lineNo > lineCount) return false;

  const pos = doc.line(lineNo).from;
  view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
  view.focus();
  return true;
}

export function dispatchGoToLine(tabId: string): boolean {
  const view = editorInstances.get(tabId);
  if (!view) return false;
  void promptGoToLine(view);
  return true;
}

export function dispatchUndo(tabId: string): boolean {
  const view = editorInstances.get(tabId);
  if (!view) return false;
  return undo(view);
}

export function dispatchRedo(tabId: string): boolean {
  const view = editorInstances.get(tabId);
  if (!view) return false;
  return redo(view);
}

// Flush function registry — replaces window._editorFlushFunctions
const flushFunctions = new Set<() => void>();

export function registerFlushFn(fn: () => void): void {
  flushFunctions.add(fn);
}

export function unregisterFlushFn(fn: () => void): void {
  flushFunctions.delete(fn);
}

export function runFlushFunctions(): void {
  for (const fn of flushFunctions) fn();
}

// Active editor view — replaces window._activeEditorView
let activeEditorView: EditorView | undefined;

export function setActiveEditorView(view: EditorView | undefined): void {
  activeEditorView = view;
}

export function getActiveEditorView(): EditorView | undefined {
  if (activeEditorView?.dom.isConnected) return activeEditorView;

  // A pane can be unmounted while the other keeps editing; fall back to the
  // view registered for the focused tab instead of losing the command target.
  activeEditorView = undefined;
  if (!appState.activeTabId) return undefined;
  const mapped = editorInstances.get(appState.activeTabId);
  return mapped?.dom.isConnected ? mapped : undefined;
}
