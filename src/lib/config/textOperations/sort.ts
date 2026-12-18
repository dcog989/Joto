import type { TextOperation } from "./types";

/**
 * Sort & Order operation IDs
 */
export type SortOperationId =
  | "sort-asc"
  | "sort-case-sensitive-asc"
  | "sort-numeric-asc"
  | "sort-length-asc"
  | "sort-desc"
  | "sort-case-sensitive-desc"
  | "sort-numeric-desc"
  | "sort-length-desc"
  | "reverse"
  | "shuffle";

/**
 * Sort & Order operations
 */
export const SORT_OPERATIONS: Record<SortOperationId, TextOperation<SortOperationId>> = {
  "sort-asc": {
    id: "sort-asc",
    category: "sort",
    execution: "client",
  },
  "sort-case-sensitive-asc": {
    id: "sort-case-sensitive-asc",
    category: "sort",
    execution: "client",
  },
  "sort-numeric-asc": {
    id: "sort-numeric-asc",
    category: "sort",
    execution: "client",
  },
  "sort-length-asc": {
    id: "sort-length-asc",
    category: "sort",
    execution: "client",
  },
  "sort-desc": {
    id: "sort-desc",
    category: "sort",
    execution: "client",
  },
  "sort-case-sensitive-desc": {
    id: "sort-case-sensitive-desc",
    category: "sort",
    execution: "client",
  },
  "sort-numeric-desc": {
    id: "sort-numeric-desc",
    category: "sort",
    execution: "client",
  },
  "sort-length-desc": {
    id: "sort-length-desc",
    category: "sort",
    execution: "client",
  },
  reverse: {
    id: "reverse",
    category: "sort",
    execution: "client",
  },
  shuffle: {
    id: "shuffle",
    category: "sort",
    execution: "client",
  },
};
