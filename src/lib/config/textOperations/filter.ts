import type { TextOperation } from "./types";

/**
 * Remove & Filter operation IDs
 */
export type FilterOperationId =
  | "remove-duplicates"
  | "remove-unique"
  | "remove-blank"
  | "remove-trailing-spaces"
  | "remove-leading-spaces"
  | "remove-all-spaces";

/**
 * Remove & Filter operations
 */
export const FILTER_OPERATIONS: Record<FilterOperationId, TextOperation<FilterOperationId>> = {
  "remove-duplicates": {
    id: "remove-duplicates",
    category: "filter",
    execution: "client",
  },
  "remove-unique": {
    id: "remove-unique",
    category: "filter",
    execution: "client",
  },
  "remove-blank": {
    id: "remove-blank",
    category: "filter",
    execution: "client",
  },
  "remove-trailing-spaces": {
    id: "remove-trailing-spaces",
    category: "filter",
    execution: "client",
  },
  "remove-leading-spaces": {
    id: "remove-leading-spaces",
    category: "filter",
    execution: "client",
  },
  "remove-all-spaces": {
    id: "remove-all-spaces",
    category: "filter",
    execution: "client",
  },
};
