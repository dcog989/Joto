import type { TextOperation } from "./types";

/**
 * Text Manipulation operation IDs
 */
export type TextManipulationOperationId =
  | "trim-whitespace"
  | "normalize-whitespace"
  | "join-lines"
  | "split-sentences"
  | "wrap-quotes"
  | "add-line-numbers"
  | "indent-lines"
  | "unindent-lines"
  | "smart-paragraphs"
  | "hard-wrap";

/**
 * Text Manipulation operations
 */
export const TEXT_MANIPULATION_OPERATIONS: Record<
  TextManipulationOperationId,
  TextOperation<TextManipulationOperationId>
> = {
  "trim-whitespace": {
    id: "trim-whitespace",
    category: "text",
    execution: "client",
  },
  "normalize-whitespace": {
    id: "normalize-whitespace",
    category: "text",
    execution: "client",
  },
  "join-lines": {
    id: "join-lines",
    category: "text",
    execution: "client",
    defaultKey: "ctrl+shift+j",
  },
  "split-sentences": {
    id: "split-sentences",
    category: "text",
    execution: "client",
  },
  "wrap-quotes": {
    id: "wrap-quotes",
    category: "text",
    execution: "client",
  },
  "add-line-numbers": {
    id: "add-line-numbers",
    category: "text",
    execution: "client",
  },
  "indent-lines": {
    id: "indent-lines",
    category: "text",
    execution: "client",
  },
  "unindent-lines": {
    id: "unindent-lines",
    category: "text",
    execution: "client",
  },
  "smart-paragraphs": {
    id: "smart-paragraphs",
    category: "text",
    execution: "client",
  },
  "hard-wrap": {
    id: "hard-wrap",
    category: "text",
    execution: "client",
  },
};
