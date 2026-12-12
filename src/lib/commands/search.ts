import type { ContentSearchResult, ContentSearchScope } from "$lib/types/api";
import { callBackend } from "$lib/utils/backend";

const EMPTY_RESULT: ContentSearchResult = { matches: [], truncated: false };

export async function searchFileContents(
  root: string,
  query: string,
  markdownOnly: boolean,
  scope: ContentSearchScope,
): Promise<ContentSearchResult> {
  return (
    (await callBackend(
      "search_file_contents",
      { root, query, markdownOnly, scope },
      "File:SearchContents",
      undefined,
      // A search interrupted by a rename or a permission error returns nothing
      // instead of a toast per keystroke.
      { ignore: true },
    )) ?? EMPTY_RESULT
  );
}
