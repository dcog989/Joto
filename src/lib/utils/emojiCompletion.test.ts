import { CompletionContext } from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { loadEmojiData } from "$lib/config/emojiData";
import { emojiCompletion } from "./emojiCompletion";

describe("emojiCompletion", () => {
  it("waits for one shortcode character after the colon", async () => {
    await loadEmojiData();
    const colonOnly = EditorState.create({ doc: ":" });
    expect(await emojiCompletion(new CompletionContext(colonOnly, 1, false))).toBeNull();

    const shortcode = EditorState.create({ doc: ":smi" });
    const result = await emojiCompletion(new CompletionContext(shortcode, 4, false));
    expect(result?.from).toBe(0);
    expect(result?.options.length).toBeGreaterThan(0);
  });

  it("does not trigger mid-word", async () => {
    await loadEmojiData();
    const state = EditorState.create({ doc: "hello:smi" });
    expect(await emojiCompletion(new CompletionContext(state, 9, false))).toBeNull();
  });
});
