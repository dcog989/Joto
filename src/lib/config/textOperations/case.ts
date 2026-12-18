import type { TextOperation } from "./types";

/**
 * Case Transformations operation IDs
 */
export type CaseOperationId =
  | "uppercase"
  | "lowercase"
  | "title-case"
  | "sentence-case"
  | "camel-case"
  | "pascal-case"
  | "snake-case"
  | "kebab-case"
  | "constant-case"
  | "swap-case"
  | "dot-case"
  | "path-case"
  | "header-case"
  | "capital-case"
  | "no-case"
  | "upper-case-first"
  | "lower-case-first";

/**
 * Case Transformations operations
 */
export const CASE_OPERATIONS: Record<CaseOperationId, TextOperation<CaseOperationId>> = {
  uppercase: {
    id: "uppercase",
    category: "case",
    execution: "client",
    defaultKey: "ctrl+shift+u",
  },
  lowercase: {
    id: "lowercase",
    category: "case",
    execution: "client",
    defaultKey: "ctrl+shift+l",
  },
  "title-case": {
    id: "title-case",
    category: "case",
    execution: "client",
  },
  "sentence-case": {
    id: "sentence-case",
    category: "case",
    execution: "client",
  },
  "camel-case": {
    id: "camel-case",
    category: "case",
    execution: "client",
  },
  "pascal-case": {
    id: "pascal-case",
    category: "case",
    execution: "client",
  },
  "snake-case": {
    id: "snake-case",
    category: "case",
    execution: "client",
  },
  "kebab-case": {
    id: "kebab-case",
    category: "case",
    execution: "client",
  },
  "constant-case": {
    id: "constant-case",
    category: "case",
    execution: "client",
  },
  "swap-case": {
    id: "swap-case",
    category: "case",
    execution: "client",
  },
  "dot-case": {
    id: "dot-case",
    category: "case",
    execution: "client",
  },
  "path-case": {
    id: "path-case",
    category: "case",
    execution: "client",
  },
  "header-case": {
    id: "header-case",
    category: "case",
    execution: "client",
  },
  "capital-case": {
    id: "capital-case",
    category: "case",
    execution: "client",
  },
  "no-case": {
    id: "no-case",
    category: "case",
    execution: "client",
  },
  "upper-case-first": {
    id: "upper-case-first",
    category: "case",
    execution: "client",
  },
  "lower-case-first": {
    id: "lower-case-first",
    category: "case",
    execution: "client",
  },
};
