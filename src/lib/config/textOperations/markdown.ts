import type { TextOperation } from "./types";

/**
 * Markdown Formatting operation IDs
 */
export type MarkdownOperationId =
  | "toggle-bullets"
  | "add-numbers"
  | "add-checkboxes"
  | "generate-toc"
  | "format-document"
  | "toggle-blockquote"
  | "toggle-code-fence"
  | "increase-heading"
  | "decrease-heading"
  | "bold"
  | "italic"
  | "insert-link"
  | "strike"
  | "inline-code";

/**
 * Markdown Formatting operations
 */
export const MARKDOWN_OPERATIONS: Record<MarkdownOperationId, TextOperation<MarkdownOperationId>> = {
  "toggle-bullets": {
    id: "toggle-bullets",
    category: "markdown",
    execution: "client",
  },
  "add-numbers": {
    id: "add-numbers",
    category: "markdown",
    execution: "client",
  },
  "add-checkboxes": {
    id: "add-checkboxes",
    category: "markdown",
    execution: "client",
  },
  "generate-toc": {
    id: "generate-toc",
    category: "markdown",
    execution: "server",
  },
  "format-document": {
    id: "format-document",
    category: "markdown",
    execution: "server",
    defaultKey: "alt+shift+f",
  },
  "toggle-blockquote": {
    id: "toggle-blockquote",
    category: "markdown",
    execution: "client",
  },
  "toggle-code-fence": {
    id: "toggle-code-fence",
    category: "markdown",
    execution: "client",
  },
  "increase-heading": {
    id: "increase-heading",
    category: "markdown",
    execution: "client",
  },
  "decrease-heading": {
    id: "decrease-heading",
    category: "markdown",
    execution: "client",
  },
  bold: {
    id: "bold",
    category: "markdown",
    execution: "client",
    defaultKey: "ctrl+b",
  },
  italic: {
    id: "italic",
    category: "markdown",
    execution: "client",
    defaultKey: "ctrl+i",
  },
  "insert-link": {
    id: "insert-link",
    category: "markdown",
    execution: "client",
    defaultKey: "ctrl+k",
  },
  strike: {
    id: "strike",
    category: "markdown",
    execution: "client",
  },
  "inline-code": {
    id: "inline-code",
    category: "markdown",
    execution: "client",
  },
};
