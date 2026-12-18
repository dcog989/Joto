import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";

export interface OutlineHeading {
  level: number;
  text: string;
  from: number;
}

const HEADING_RE = /^(?:ATXHeading|SetextHeading)([1-6])$/;
const LEADING_MARKERS_RE = /^\s*#{1,6}\s*/;
const TRAILING_MARKERS_RE = /(?:^#+|\s+#+)\s*$/;
const SETEXT_UNDERLINE_RE = /\n[=-]+\s*$/;
const PERMITTED_SLUG_RE = /[^\p{L}\p{M}\p{N}\p{Pc} -]/gu;
const FOOTNOTE_TOKEN_RE = /(^|\n)[ \t]{0,3}\[\^([^\]\n]+)\]:|\[\^([^\]\n]+)\]/g;

const SKIP_TEXT_NODES = new Set([
  "HeaderMark",
  "LinkMark",
  "EmphasisMark",
  "StrikethroughMark",
  "CodeMark",
  "URL",
  "LinkTitle",
  "LinkLabel",
  "HTMLTag",
  "Comment",
]);

/** The incremental tree can stop early; the outline needs the whole document. */
const FULL_PARSE_BUDGET_MS = 250;

interface CollectedHeading extends OutlineHeading {
  anchor: string;
}

interface AnchorState {
  used: Set<string>;
  nextSuffix: Map<string, number>;
}

function slugify(text: string): string {
  return text.toLowerCase().replace(PERMITTED_SLUG_RE, "").replace(/ /g, "-");
}

function createAnchorState(): AnchorState {
  // Matches comrak's Anchorizer, which reserves the empty string up front.
  return { used: new Set([""]), nextSuffix: new Map() };
}

function anchorize(state: AnchorState, text: string): string {
  const base = slugify(text.trim());
  let uniq = state.nextSuffix.get(base) ?? 0;
  let anchor: string;
  while (true) {
    anchor = uniq === 0 ? base : `${base}-${uniq}`;
    if (!state.used.has(anchor)) break;
    uniq++;
  }
  state.used.add(anchor);
  state.nextSuffix.set(base, uniq + 1);
  return anchor;
}

function reserveIfCanonical(state: AnchorState, id: string): void {
  if (slugify(id) === id) anchorize(state, id);
}

/** Reserves the footnote IDs comrak writes before anchorizing headings. */
function reserveFootnoteIds(state: EditorState, anchorState: AnchorState): void {
  const source = state.doc.toString();
  const referenceCounts = new Map<string, number>();
  FOOTNOTE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null = FOOTNOTE_TOKEN_RE.exec(source);
  while (match) {
    const definition = match[2];
    const reference = match[3];
    if (definition !== undefined) {
      reserveIfCanonical(anchorState, `fn-${definition}`);
    } else if (reference !== undefined) {
      const count = (referenceCounts.get(reference) ?? 0) + 1;
      referenceCounts.set(reference, count);
      reserveIfCanonical(anchorState, count > 1 ? `fnref-${reference}-${count}` : `fnref-${reference}`);
    }
    match = FOOTNOTE_TOKEN_RE.exec(source);
  }
}

function decodeEntity(raw: string): string {
  if (typeof document === "undefined") return raw;
  const area = document.createElement("textarea");
  area.innerHTML = raw;
  return area.value;
}

/** Heading text as rendered inline content, without Markdown markers or URLs. */
function collectHeadingText(state: EditorState, node: SyntaxNode): string {
  let text = "";
  const walk = (from: number, to: number, parent: SyntaxNode) => {
    let pos = from;
    let child = parent.firstChild;
    while (child) {
      if (child.from > pos) text += state.sliceDoc(pos, child.from);
      if (child.name === "Entity") {
        text += decodeEntity(state.sliceDoc(child.from, child.to));
      } else if (!SKIP_TEXT_NODES.has(child.name)) {
        walk(child.from, child.to, child);
      }
      pos = Math.max(pos, child.to);
      child = child.nextSibling;
    }
    if (pos < to) text += state.sliceDoc(pos, to);
  };
  walk(node.from, node.to, node);
  return text;
}

function collectHeadings(state: EditorState): CollectedHeading[] {
  const headings: CollectedHeading[] = [];
  const doc = state.doc;
  const tree = ensureSyntaxTree(state, doc.length, FULL_PARSE_BUDGET_MS) ?? syntaxTree(state);
  const anchorState = createAnchorState();
  reserveFootnoteIds(state, anchorState);

  tree.iterate({
    enter: (node) => {
      const match = HEADING_RE.exec(node.name);
      if (!match) return;
      let text = doc.sliceString(node.from, node.to);
      if (node.name.startsWith("SetextHeading")) {
        text = text.replace(SETEXT_UNDERLINE_RE, "").replace(/\s+/g, " ").trim();
      } else {
        text = text.replace(LEADING_MARKERS_RE, "").replace(TRAILING_MARKERS_RE, "");
      }
      headings.push({
        level: Number(match[1]),
        text,
        from: node.from,
        anchor: anchorize(anchorState, collectHeadingText(state, node.node)),
      });
      return false;
    },
  });

  return headings;
}

/** Headings from the editor's own parser, so the outline exists with the preview closed. */
export function collectOutlineHeadings(state: EditorState): OutlineHeading[] {
  return collectHeadings(state).map(({ level, text, from }) => ({ level, text, from }));
}

export function jumpToHeading(view: EditorView, from: number): void {
  view.dispatch({
    selection: { anchor: from },
    effects: EditorView.scrollIntoView(from, { y: "start", yMargin: 24 }),
  });
  view.focus();
}

/** GFM anchor for heading text, matching comrak's anchorizer for plain headings. */
export function headingAnchor(text: string): string {
  return slugify(text.trim());
}

/** Jumps to the heading whose anchor matches; false when no heading does. */
export function jumpToAnchor(view: EditorView, anchor: string): boolean {
  const id = anchor.toLowerCase();
  const heading = collectHeadings(view.state).find((h) => h.anchor === id);
  if (!heading) return false;
  jumpToHeading(view, heading.from);
  return true;
}
