import { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callBackendSafe: vi.fn(),
}));

vi.mock("$lib/utils/backend", () => ({ callBackendSafe: mocks.callBackendSafe }));

import type { EditorTab } from "$lib/stores/editorTypes";
import { appContext } from "$lib/stores/state.svelte";
import type { LintDiagnostic } from "$lib/types/api";
import { markdownLintState, resetMarkdownLintState } from "$lib/utils/markdownLint.svelte";
import { forceMarkdownRelint, lintMarkdownView } from "$lib/utils/markdownLintExtension.svelte";

function makeTab(id: string, content: string, path = "/notes/doc.md"): EditorTab {
  return { id, content, path, sizeBytes: content.length } as unknown as EditorTab;
}

function fakeView(tabId: string, content: string): EditorView {
  const doc = Text.of(content.split("\n"));
  return {
    _currentTabId: tabId,
    state: { doc },
    dispatch: vi.fn(),
    plugin: () => undefined,
    dom: { isConnected: true },
  } as unknown as EditorView;
}

function makeDiagnostic(message: string): LintDiagnostic {
  return {
    message,
    line: 1,
    column: 1,
    end_line: 1,
    end_column: 2,
    severity: "warning",
    fixable: false,
    rule_name: null,
    source: "rumdl",
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function setActiveTab(tab: EditorTab) {
  appContext.editor.tabs = [tab];
  appContext.app.activeTabId = tab.id;
}

afterEach(() => {
  mocks.callBackendSafe.mockReset();
  appContext.editor.tabs = [];
  appContext.app.activeTabId = null;
  resetMarkdownLintState();
});

describe("lintMarkdownView", () => {
  it("discards an in-flight result after a settings relint", async () => {
    const tab = makeTab("tab-stale", "body");
    setActiveTab(tab);
    const first = deferred<LintDiagnostic[] | null>();
    const second = deferred<LintDiagnostic[] | null>();
    mocks.callBackendSafe.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const view = fakeView(tab.id, tab.content);

    const oldRun = lintMarkdownView(view);
    forceMarkdownRelint(view);
    const newRun = lintMarkdownView(view);

    second.resolve([makeDiagnostic("new")]);
    await newRun;
    expect(markdownLintState.diagnostics.map((d) => d.message)).toEqual(["new"]);

    first.resolve([makeDiagnostic("old")]);
    await oldRun;
    expect(markdownLintState.diagnostics.map((d) => d.message)).toEqual(["new"]);
  });

  it("does not cache a failed lint as a clean result", async () => {
    const tab = makeTab("tab-fail", "body");
    setActiveTab(tab);
    mocks.callBackendSafe.mockResolvedValue(null);
    const view = fakeView(tab.id, tab.content);

    await lintMarkdownView(view);
    await lintMarkdownView(view);

    expect(mocks.callBackendSafe).toHaveBeenCalledTimes(2);
  });

  it("re-lints when the tab path changes even if content matches", async () => {
    const tab = makeTab("tab-path", "body", "/a/doc.md");
    setActiveTab(tab);
    mocks.callBackendSafe
      .mockResolvedValueOnce([makeDiagnostic("old project")])
      .mockResolvedValueOnce([makeDiagnostic("new project")]);
    const view = fakeView(tab.id, tab.content);

    await lintMarkdownView(view);
    await lintMarkdownView(view);
    expect(mocks.callBackendSafe).toHaveBeenCalledTimes(1);

    appContext.editor.tabs[0].path = "/b/doc.md";
    await lintMarkdownView(view);
    expect(mocks.callBackendSafe).toHaveBeenCalledTimes(2);
    expect(mocks.callBackendSafe.mock.calls[1][1]).toMatchObject({ filePath: "/b/doc.md" });
  });
});
