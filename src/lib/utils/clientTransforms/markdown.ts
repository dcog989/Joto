import { INDENT_RE, linesMap } from "./helpers";

const BULLET_RE = /^[-*+]\s/;
const NUMBER_RE = /^\d+\.\s/;
const CHECKBOX_RE = /^- \[[ x]\]\s/;
const MARKER = String.raw`(?:-\s*\[[ x]\]|[0-9]+\.|[-*+])`;
const LIST_MARKER_CONTENT_RE = new RegExp(`^${MARKER}\\s+`);
const LIST_MARKER_RE = new RegExp(`^(\\s*)(${MARKER})\\s+`);
const BLOCKQUOTE_RE = /^>\s?/;
const CODE_FENCE_RE = /^```/;
const HEADING_RE = /^(\s*)(#{1,6})(?=\s|$)(.*)$/;

export function hasBullets(text: string): boolean {
  const nonEmpty = text.split("\n").filter((l) => l.trim());
  return nonEmpty.length > 0 && nonEmpty.every((l) => BULLET_RE.test(l.trim()));
}

export function toggleBullets(text: string): string {
  const lines = text.split("\n");
  if (hasBullets(text)) {
    return lines.map((l) => l.replace(LIST_MARKER_RE, "$1")).join("\n");
  }
  return lines
    .map((l) => {
      const trimmed = l.trim();
      if (!trimmed || BULLET_RE.test(trimmed) || NUMBER_RE.test(trimmed) || CHECKBOX_RE.test(trimmed)) return l;
      const leadingSpace = l.match(INDENT_RE)?.[0] || "";
      return `${leadingSpace}- ${trimmed}`;
    })
    .join("\n");
}

function stripMarkerAndIndent(line: string): { indent: string; content: string } {
  const indent = line.match(INDENT_RE)?.[0] ?? "";
  const content = line.slice(indent.length).replace(LIST_MARKER_CONTENT_RE, "");
  return { indent, content };
}

export function addNumbers(text: string): string {
  let num = 1;
  return text
    .split("\n")
    .map((l) => {
      if (!l.trim()) return l;
      const { indent, content } = stripMarkerAndIndent(l);
      return `${indent}${num++}. ${content.trim()}`;
    })
    .join("\n");
}

export function addCheckboxes(text: string): string {
  return linesMap(text, (l) => {
    if (!l.trim()) return l;
    const { indent, content } = stripMarkerAndIndent(l);
    return `${indent}- [ ] ${content.trim()}`;
  });
}

export function toggleBlockquote(text: string): string {
  const lines = text.split("\n");
  const nonEmpty = lines.filter((l) => l.trim());
  const allHaveBlockquote = nonEmpty.length > 0 && nonEmpty.every((l) => BLOCKQUOTE_RE.test(l));
  if (allHaveBlockquote) {
    return lines.map((l) => l.replace(BLOCKQUOTE_RE, "")).join("\n");
  }
  return lines.map((l) => (l.trim() && !BLOCKQUOTE_RE.test(l) ? `> ${l}` : l)).join("\n");
}

export function toggleCodeFence(text: string): string {
  const trailingNewlines = /\n*$/.exec(text)?.[0] ?? "";
  const body = text.slice(0, text.length - trailingNewlines.length);
  const lines = body.split("\n");
  const hasFence = lines.length >= 2 && CODE_FENCE_RE.test(lines[0]) && CODE_FENCE_RE.test(lines[lines.length - 1]);
  if (hasFence) {
    return lines.slice(1, -1).join("\n") + trailingNewlines;
  }
  return `\`\`\`\n${text}\n\`\`\``;
}

export function increaseHeading(text: string): string {
  return linesMap(text, (l) => {
    const match = HEADING_RE.exec(l);
    if (!match) return `# ${l}`;
    const [, indent, hashes, rest] = match;
    if (hashes.length >= 6) return l;
    return `${indent}#${hashes}${rest}`;
  });
}

export function decreaseHeading(text: string): string {
  return linesMap(text, (l) => {
    const match = HEADING_RE.exec(l);
    if (!match) return l;
    const [, indent, hashes, rest] = match;
    if (hashes.length > 1) return `${indent}${hashes.slice(1)}${rest}`;
    return `${indent}${rest.replace(/^\s+/, "")}`;
  });
}
