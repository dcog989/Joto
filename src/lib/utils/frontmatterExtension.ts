import type { BlockContext, MarkdownExtension } from "@lezer/markdown";

// shortcut: BlockContext keeps its document input private; read it only to
// sniff JSON frontmatter before consuming lines. Replace if Lezer exposes a reader.
function readInput(cx: BlockContext): string {
  const { input } = cx as unknown as { input: { length: number; read(from: number, to: number): string } };
  return input.read(0, input.length);
}

const DELIMITERS = ["---", "+++", ";;;", "{"] as const;
const CLOSING_DELIMITER: Record<string, string> = {
  "---": "---",
  "+++": "+++",
  ";;;": ";;;",
  "{": "}",
};

function matchDelimiter(text: string): string | null {
  const trimmed = text.trimEnd();
  for (const d of DELIMITERS) {
    if (trimmed === d) return d;
  }
  return null;
}

/** Finds the line count of a valid `{...}` JSON frontmatter block, matching
 * the backend's brace-depth and string-aware scanner. */
function scanBraceJson(text: string): number | null {
  const firstNewline = text.indexOf("\n");
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  if (firstLine.trimEnd() !== "{") return null;

  let braceDepth = 1;
  let inString = false;
  let escaped = false;
  let lineCount = 1;
  let pos = firstNewline === -1 ? text.length : firstNewline + 1;
  while (pos < text.length) {
    const newline = text.indexOf("\n", pos);
    const segmentEnd = newline === -1 ? text.length : newline + 1;
    const segment = text.slice(pos, segmentEnd);
    const line = segment.endsWith("\n") ? segment.slice(0, -1) : segment;
    lineCount++;
    for (const c of line) {
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") braceDepth++;
      else if (c === "}") braceDepth--;
    }
    if (braceDepth === 0) {
      try {
        JSON.parse(text.slice(0, segmentEnd));
      } catch {
        return null;
      }
      return lineCount;
    }
    if (newline === -1) return null;
    pos = segmentEnd;
  }
  return null;
}

/**
 * Parses a leading frontmatter block (`---`, `+++`, `;;;`, or `{...}`) as a
 * single `Frontmatter` node so its body is not rendered as document content.
 */
export const frontmatterExtension: MarkdownExtension = {
  defineNodes: [{ name: "Frontmatter", block: true }],
  parseBlock: [
    {
      name: "Frontmatter",
      before: "HorizontalRule",
      parse(cx, line) {
        if (cx.lineStart !== 0) return false;
        const open = matchDelimiter(line.text);
        if (!open) return false;

        if (open === "{") {
          const lineCount = scanBraceJson(readInput(cx));
          if (lineCount === null) return false;
          const from = cx.lineStart;
          for (let index = 1; index < lineCount; index++) {
            if (!cx.nextLine()) break;
          }
          cx.nextLine();
          cx.addElement(cx.elt("Frontmatter", from, cx.prevLineEnd()));
          return true;
        }

        const closing = CLOSING_DELIMITER[open];
        const from = cx.lineStart;
        let to = -1;

        while (cx.nextLine()) {
          if (line.text.trimEnd() === closing) {
            cx.nextLine();
            to = cx.prevLineEnd();
            break;
          }
        }

        // A block parser must not return false after consuming lines, and the
        // context cannot rewind. Like an unclosed fence, an unclosed delimiter
        // runs to the end of the document; anything else drops the rest of the
        // file's syntax tree.
        if (to < 0) to = cx.prevLineEnd();
        cx.addElement(cx.elt("Frontmatter", from, to));
        return true;
      },
    },
  ],
};

/**
 * Editor parser extensions. Frontmatter is parsed as its own block; everything
 * else follows the standard Markdown grammar, including setext headings.
 */
export const editorMarkdownExtensions: MarkdownExtension = frontmatterExtension;
