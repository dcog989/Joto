import {
  autocompletion,
  type CompletionContext,
  type CompletionResult,
  closeBracketsKeymap,
  completeAnyWord,
  completionKeymap,
} from "@codemirror/autocomplete";
import { defaultKeymap, deleteGroupForward, historyKeymap, indentWithTab } from "@codemirror/commands";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { EditorView, type KeyBinding, keymap } from "@codemirror/view";
import { commands } from "$lib/commands/commands";
import { cmHandlerMap } from "$lib/components/editor/codemirror/editorBindings";
import { recordCommandUsage } from "$lib/stores/settingsState.svelte";
import { appContext } from "$lib/stores/state.svelte";
import { emojiCompletion, emojiCompletionTrigger } from "$lib/utils/emojiCompletion";
import { fenceCursorPlugin, fenceLanguageCompletion } from "$lib/utils/fenceLanguageCompletion";
import { KEY_NAMES, resolveShortcut } from "$lib/utils/shortcuts";

// CodeMirror compares key names case-sensitively against `event.key` ("ArrowUp",
// "PageDown", ...), so title-casing only works for single-word names.
// Recorded Shift+symbol chords keep the shifted character as the key (for
// example Ctrl+Shift+1 is "!"), while CodeMirror matches them by their unshifted
// keyCode with Shift; map the shifted symbol back so the binding resolves.
const SHIFTED_BASE_KEY: Record<string, string> = {
  "!": "1",
  "@": "2",
  "#": "3",
  $: "4",
  "%": "5",
  "^": "6",
  "&": "7",
  "*": "8",
  "(": "9",
  ")": "0",
  _: "-",
  "+": "=",
  "{": "[",
  "}": "]",
  "|": "\\",
  ":": ";",
  '"': "'",
  "<": ",",
  ">": ".",
  "?": "/",
  "~": "`",
};

export function toCmKey(registryKey: string): string {
  let rest = registryKey.toLowerCase();
  const mods: string[] = [];
  let hasShift = false;
  for (;;) {
    const match = /^(ctrl|meta|alt|shift)\+/.exec(rest);
    if (!match) break;
    const mod = match[1];
    if (mod === "shift") {
      mods.push("Shift");
      hasShift = true;
    } else if (mod === "alt") {
      mods.push("Alt");
    } else {
      mods.push("Mod");
    }
    rest = rest.slice(match[0].length);
  }
  if (!rest) return "";
  const keyPart =
    rest.length === 1
      ? hasShift
        ? (SHIFTED_BASE_KEY[rest] ?? rest)
        : rest
      : (KEY_NAMES[rest] ?? rest[0].toUpperCase() + rest.slice(1));
  return [...mods, keyPart].join("-");
}

/**
 * Custom completion source that wraps completeAnyWord but filters out
 * candidates that match the currently typed word exactly.
 */
export async function smartCompleteAnyWord(context: CompletionContext): Promise<CompletionResult | null> {
  const result = await completeAnyWord(context);
  if (!result) return null;

  const before = context.matchBefore(/\w+/);
  if (!before) return result;

  const typed = before.text;

  // Filter out exact matches
  const filteredOptions = result.options.filter((opt) => opt.label !== typed);

  if (filteredOptions.length === 0) return null;

  return {
    ...result,
    options: filteredOptions,
  };
}

export function getAutocompletionConfig() {
  if (appContext.settings.autocompleteDelay < 0) return [];
  return [
    emojiCompletionTrigger,
    fenceCursorPlugin,
    autocompletion({
      activateOnTyping: true,
      activateOnTypingDelay: appContext.settings.autocompleteDelay,
      closeOnBlur: true,
      defaultKeymap: true,
      aboveCursor: false,
      maxRenderedOptions: 100,
      override: [emojiCompletion, fenceLanguageCompletion, smartCompleteAnyWord],
    }),
  ];
}

export function createWrapExtension(isLargeFile = false) {
  if (isLargeFile) return [];
  const column = appContext.settings.wrapGuideColumn;
  const extensions = [];
  if (column >= 0) {
    extensions.push(EditorView.lineWrapping);
    if (column > 0) {
      extensions.push(
        EditorView.theme({
          ".cm-content": { maxWidth: `${column}ch` },
          ".cm-scroller": { width: "100%" },
        }),
      );
    }
  }
  return extensions;
}

const commandDefaultKeys = new Map<string, string>();
for (const cmd of commands) {
  if (cmd.defaultKey) {
    commandDefaultKeys.set(cmd.id, cmd.defaultKey);
  }
}

const IS_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

// CodeMirror's deleteGroupForward stops at the line end, so Ctrl+Delete there
// removes only the line break. Extend it over the next line's indentation so
// the caret lands on its first word, as other editors do.
export function deleteWordForwardAtLineEnd(view: EditorView): boolean {
  const { state } = view;
  const cursor = state.selection.main;
  const line = state.doc.lineAt(cursor.head);
  if (!cursor.empty || cursor.head !== line.to || line.number === state.doc.lines) {
    return deleteGroupForward(view);
  }
  const next = state.doc.line(line.number + 1);
  const indent = /^[ \t]*/.exec(next.text)?.[0].length ?? 0;
  view.dispatch({
    changes: { from: cursor.head, to: next.from + indent },
    selection: { anchor: cursor.head },
    scrollIntoView: true,
    userEvent: "delete.forward",
  });
  return true;
}

// Settings and CodeMirror's default map write the same chord in different
// orders ("Mod-Shift-k" vs "Shift-Mod-k"), so compare them in one form.
export function canonicalKey(key: string): string {
  const parts = key.split("-");
  const keyName = parts.pop() ?? "";
  const mods = new Set<string>();
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (lower === "mod") mods.add(IS_MAC ? "Meta" : "Ctrl");
    else if (lower === "ctrl" || lower === "control") mods.add("Ctrl");
    else if (lower === "meta" || lower === "cmd") mods.add("Meta");
    else if (lower === "alt") mods.add("Alt");
    else if (lower === "shift") mods.add("Shift");
  }
  return [...["Alt", "Ctrl", "Meta", "Shift"].filter((mod) => mods.has(mod)), keyName].join("-");
}

function addFilteredKey(keys: Set<string>, cmKey: string): void {
  const key = canonicalKey(cmKey);
  keys.add(key);
  const lastChar = key.at(-1);
  if (lastChar && /^[a-zA-Z]$/.test(lastChar)) {
    const prefix = key.slice(0, -1);
    keys.add(prefix + lastChar.toUpperCase());
    keys.add(prefix + lastChar.toLowerCase());
  }
}

export function getEditorKeymap(customKeymap: KeyBinding[] = []) {
  const cmBindings: KeyBinding[] = [];
  const filteredKeys = new Set<string>();

  for (const def of cmHandlerMap) {
    const customKey = appContext.settings.customShortcuts[def.registryKey];
    const defaultKey = commandDefaultKeys.get(def.registryKey);
    const key = resolveShortcut(customKey, defaultKey);
    if (!key) {
      // Still free the default chord, or CodeMirror's default map keeps running it.
      if (defaultKey) addFilteredKey(filteredKeys, toCmKey(defaultKey));
      continue;
    }
    const cmKey = toCmKey(key);

    cmBindings.push({
      key: cmKey,
      run: (view) => {
        const handled = def.handler(view);
        if (handled) recordCommandUsage(def.registryKey);
        return handled;
      },
      preventDefault: true,
    });
    addFilteredKey(filteredKeys, cmKey);

    // A custom key replaces the default: free the old one, or the default
    // keymap below still runs the command on it.
    if (customKey && defaultKey) addFilteredKey(filteredKeys, toCmKey(defaultKey));
  }

  // Command bindings (including user shortcuts) come before the fixed
  // spellcheck keymap so an explicit shortcut on F8/Ctrl+F8 still wins.
  return keymap.of([
    ...cmBindings,
    ...customKeymap,
    ...(completionKeymap as KeyBinding[]),
    ...(historyKeymap.filter((binding) => !filteredKeys.has(canonicalKey(binding.key ?? ""))) as KeyBinding[]),
    ...(closeBracketsKeymap as KeyBinding[]),
    // lang-markdown's keymap is disabled; keep its Enter continuation without
    // re-introducing deleteMarkupBackward on Backspace.
    { key: "Enter", run: insertNewlineContinueMarkup },
    { key: "Mod-Delete", mac: "Alt-Delete", run: deleteWordForwardAtLineEnd },
    ...(defaultKeymap.filter(
      (binding) => binding.key !== "Tab" && !filteredKeys.has(canonicalKey(binding.key ?? "")),
    ) as KeyBinding[]),
    indentWithTab,
  ]);
}
