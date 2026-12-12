import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchFileContents } from "$lib/commands/search";
import type { ContentMatch, ContentSearchResult } from "$lib/types/api";
import { treeSearchScope } from "$lib/utils/searchScope";
import { contentSearchStore, runContentSearch } from "./contentSearchStore.svelte";

vi.mock("$lib/commands/search", () => ({
  searchFileContents: vi.fn(),
}));

const mockedSearch = vi.mocked(searchFileContents);

function hit(path: string, line: number): ContentMatch {
  return { path, line, text: `line ${line}` };
}

function result(matches: ContentMatch[], truncated = false): ContentSearchResult {
  return { matches, truncated };
}

beforeEach(() => {
  mockedSearch.mockReset();
  contentSearchStore.matches = [];
  contentSearchStore.truncated = false;
  contentSearchStore.loading = false;
});

describe("runContentSearch", () => {
  it("clears the results for an empty query without calling the backend", async () => {
    await runContentSearch("/root", "   ", false);

    expect(mockedSearch).not.toHaveBeenCalled();
    expect(contentSearchStore.matches).toEqual([]);
    expect(contentSearchStore.loading).toBe(false);
  });

  it("stores the matches and the truncation flag", async () => {
    mockedSearch.mockResolvedValueOnce(result([hit("/a.md", 3)], true));

    await runContentSearch("/root", "needle", true);

    expect(mockedSearch).toHaveBeenCalledWith("/root", "needle", true, treeSearchScope(false));
    expect(contentSearchStore.matches.map((match) => match.path)).toEqual(["/a.md"]);
    expect(contentSearchStore.truncated).toBe(true);
  });

  it("drops a slow result that a newer query already replaced", async () => {
    let finishSlow: (value: ContentSearchResult) => void = () => {};
    mockedSearch.mockImplementationOnce(
      () =>
        new Promise<ContentSearchResult>((resolve) => {
          finishSlow = resolve;
        }),
    );
    mockedSearch.mockResolvedValueOnce(result([hit("/second.md", 1)]));

    const slow = runContentSearch("/root", "first", false);
    await runContentSearch("/root", "second", false);
    finishSlow(result([hit("/first.md", 1)]));
    await slow;

    expect(contentSearchStore.matches.map((match) => match.path)).toEqual(["/second.md"]);
  });
});
