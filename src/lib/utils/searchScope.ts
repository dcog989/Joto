import type { ContentSearchScope } from "$lib/types/api";
import { MARKDOWN_EXTENSIONS } from "$lib/utils/fileValidation";

/** Symlink loops cannot fan out forever; deeper entries are not walked. */
export const MAX_TREE_DEPTH = 32;

/**
 * Folders neither walk enters whatever the hidden-files setting says: they hold
 * generated or tool data, never notes.
 */
export const TREE_SKIP_DIRS = ["node_modules", ".git", "__pycache__"];

/**
 * The walk rules the file tree applies, handed to the backend content search
 * with every query so both walks cannot drift apart.
 */
export function treeSearchScope(showHidden: boolean): ContentSearchScope {
  return {
    maxDepth: MAX_TREE_DEPTH,
    skipDirs: [...TREE_SKIP_DIRS],
    markdownExtensions: [...MARKDOWN_EXTENSIONS],
    showHidden,
  };
}
