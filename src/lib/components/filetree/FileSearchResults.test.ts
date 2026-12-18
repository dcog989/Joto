import { render } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { contentSearchStore } from "$lib/stores/contentSearchStore.svelte";
import FileSearchResults from "./FileSearchResults.svelte";

vi.mock("$lib/utils/fileSystem", () => ({
  openFileAtLine: vi.fn(),
}));

describe("FileSearchResults", () => {
  beforeEach(() => {
    contentSearchStore.matches = [];
    contentSearchStore.truncated = false;
    contentSearchStore.loading = false;
  });

  it("highlights hits using the trimmed query sent to the backend", () => {
    contentSearchStore.matches = [{ path: "/root/a.md", line: 1, text: "a note here" }];

    const { container } = render(FileSearchResults, { root: "/root", query: " note " });

    expect(container.querySelector("mark")?.textContent).toBe("note");
  });
});
