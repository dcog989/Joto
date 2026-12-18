import { syntaxTree } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { MessageKey } from "$lib/i18n";

export interface CodeBlockCopyDeps {
  translate: (key: MessageKey) => string;
  showToast: (type: "info" | "success" | "warning" | "error", message: string) => void;
}

export function createCodeBlockCopyHandler(deps: CodeBlockCopyDeps): Extension {
  return EditorView.domEventHandlers({
    mousedown: (event, view) => {
      const target = event.target as HTMLElement;
      if (!target.classList.contains("cm-code-info")) return false;

      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null) return false;

      const tree = syntaxTree(view.state);
      let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, 1);
      while (node && node.name !== "FencedCode") {
        node = node.parent;
      }
      if (!node) return false;

      const fencedNode = node;

      const doc = view.state.doc;
      // CodeText ranges hold the code content without fence lines or container
      // prefixes (e.g. blockquote `>`), and include the newlines between lines.
      const code = fencedNode
        .getChildren("CodeText")
        .map((child) => doc.sliceString(child.from, child.to))
        .join("");
      navigator.clipboard
        .writeText(code)
        .then(() => deps.showToast("success", deps.translate("preview.codeCopied")))
        .catch(() => deps.showToast("error", deps.translate("common.copyFailed")));

      return true;
    },
  });
}
