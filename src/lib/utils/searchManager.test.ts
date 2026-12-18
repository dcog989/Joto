import { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { waitForTabContentLoad } from "$lib/services/tabLoadStateMachine";
import type { EditorTab } from "$lib/stores/editorStore.svelte";
import { appContext } from "$lib/stores/state.svelte";
import {
  buildSearchRegex,
  countMatches,
  replaceAllInTabs,
  searchAllTabs,
  searchState,
  selectNearestMatch,
} from "./searchManager.svelte";

vi.mock("$lib/services/tabLoadStateMachine", () => ({
  waitForTabContentLoad: vi.fn(),
}));

const mockedWaitForTabContentLoad = vi.mocked(waitForTabContentLoad);

function makeTab(id: string, content: string, contentLoaded = true): EditorTab {
  return {
    id,
    title: id,
    content,
    lastSavedHash: "",
    isDirty: false,
    path: `/${id}.md`,
    sizeBytes: content.length,
    wordCount: 0,
    lineCount: 1,
    widestColumn: 0,
    cursor: { anchor: 0, head: 0 },
    lineEnding: "LF",
    encoding: "UTF-8",
    hasBom: false,
    contentLoaded,
  };
}

function resetSearchState() {
  searchState.findText = "";
  searchState.replaceText = "";
  searchState.useRegex = false;
  searchState.matchCase = false;
  searchState.matchWholeWord = false;
  searchState.regexError = null;
  searchState.allTabsResults.clear();
}

function requireRegex(): RegExp {
  const regex = buildSearchRegex();
  if (!regex) throw new Error("expected buildSearchRegex to return a regex");
  return regex;
}

describe("buildSearchRegex", () => {
  beforeEach(resetSearchState);

  it("treats metacharacters as literal text in plain mode", () => {
    searchState.findText = "a.b*";
    const regex = requireRegex();
    expect("a.b* here".match(regex)).toHaveLength(1);
    expect("axbb here".match(regex)).toBeNull();
  });

  it("keeps whole-word boundaries around every alternative in regex mode", () => {
    searchState.useRegex = true;
    searchState.matchWholeWord = true;
    searchState.findText = "cat|dog";
    const regex = requireRegex();
    expect("a cat and a dog".match(regex)).toEqual(["cat", "dog"]);
    expect("catapult".match(regex)).toBeNull();
    expect("dogma".match(regex)).toBeNull();
  });

  it("is case-insensitive only when match case is off", () => {
    searchState.findText = "note";
    expect("NOTE".match(requireRegex())).not.toBeNull();
    searchState.matchCase = true;
    expect("NOTE".match(requireRegex())).toBeNull();
  });

  it("reports an invalid regex instead of throwing", () => {
    searchState.useRegex = true;
    searchState.findText = "(";
    expect(buildSearchRegex()).toBeNull();
    expect(searchState.regexError).toBeTruthy();
  });
});

describe("countMatches", () => {
  it("counts non-overlapping matches", () => {
    expect(countMatches("aaaa", /aa/g)).toBe(2);
  });

  it("advances past zero-length matches instead of looping", () => {
    expect(countMatches("a\nb\nc", /^/gm)).toBe(3);
  });
});

describe("searchAllTabs", () => {
  beforeEach(() => {
    resetSearchState();
    appContext.editor.tabs = [];
    mockedWaitForTabContentLoad.mockReset();
  });

  afterEach(() => {
    appContext.editor.tabs = [];
  });

  it("drops the previous result list when the regex is invalid", async () => {
    searchState.findText = "(";
    searchState.useRegex = true;
    searchState.allTabsResults.set("t1", 3);

    await searchAllTabs();

    expect(searchState.allTabsResults.size).toBe(0);
  });

  it("loads restored unloaded tabs before counting their matches", async () => {
    appContext.editor.tabs = [makeTab("t1", "needle"), makeTab("t2", "", false)];
    mockedWaitForTabContentLoad.mockImplementation(async (id) => {
      const tab = appContext.editor.tabs.find((t) => t.id === id);
      if (tab) {
        tab.content = "restored needle";
        tab.contentLoaded = true;
      }
      return true;
    });
    searchState.findText = "needle";

    await searchAllTabs();

    expect(mockedWaitForTabContentLoad).toHaveBeenCalledWith("t2");
    expect([...searchState.allTabsResults.entries()]).toEqual([
      ["t1", 1],
      ["t2", 1],
    ]);
  });
});

describe("replaceAllInTabs", () => {
  beforeEach(() => {
    resetSearchState();
    appContext.editor.tabs = [];
    mockedWaitForTabContentLoad.mockReset();
  });

  afterEach(() => {
    appContext.editor.tabs = [];
  });

  it("replaces across loaded and lazily restored tabs and refreshes results", async () => {
    appContext.editor.tabs = [makeTab("t1", "foo foo"), makeTab("t2", "", false)];
    mockedWaitForTabContentLoad.mockImplementation(async (id) => {
      const tab = appContext.editor.tabs.find((t) => t.id === id);
      if (tab) {
        tab.content = "foo bar foo";
        tab.contentLoaded = true;
      }
      return true;
    });
    searchState.findText = "foo";
    searchState.replaceText = "bar";

    const count = await replaceAllInTabs();

    expect(count).toBe(4);
    expect(appContext.editor.tabs[0].content).toBe("bar bar");
    expect(appContext.editor.tabs[1].content).toBe("bar bar bar");
    expect(appContext.editor.tabs[0].isDirty).toBe(true);
    expect(searchState.allTabsResults.size).toBe(0);
  });

  it("advances on zero-length matches across tabs", async () => {
    appContext.editor.tabs = [makeTab("t1", "ab")];
    searchState.findText = "x*";
    searchState.useRegex = true;
    searchState.replaceText = "-";

    const count = await replaceAllInTabs();

    expect(count).toBe(3);
    expect(appContext.editor.tabs[0].content).toBe("-a-b-");
  });
});

describe("selectNearestMatch", () => {
  beforeEach(resetSearchState);

  it("selects the next match at or after the cursor", () => {
    searchState.findText = "foo";
    let state = EditorState.create({ doc: "foo bar foo", selection: { anchor: 4 } });
    const view = {
      get state() {
        return state;
      },
      dispatch(spec: { selection?: { anchor: number; head: number } }) {
        state = state.update({ selection: spec.selection }).state;
      },
    } as unknown as EditorView;

    selectNearestMatch(view);

    expect(state.selection.main.from).toBe(8);
    expect(state.selection.main.to).toBe(11);
  });
});
