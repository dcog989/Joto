/**
 * Operation definition with execution routing metadata.
 */
export interface TextOperation<TId extends string = string> {
  id: TId;
  category: string;
  execution: "client" | "server";
  /**
   * Default keyboard shortcut for this operation.
   */
  defaultKey?: string;
}

/**
 * Category definition
 */
export interface OperationCategory {
  id: string;
}
