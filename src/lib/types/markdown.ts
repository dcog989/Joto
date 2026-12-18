export type MarkdownFlavor = "commonmark" | "gfm";

export interface HeadingEntry {
  level: number;
  text: string;
  anchor_id: string;
  /** 1-based line where the heading ends (underline for setext headings). */
  end_line?: number;
}

export interface RenderResult {
  html: string;
  headings: HeadingEntry[];
  /** True when the backend render failed and `html` is the fallback error block. */
  failed?: boolean;
}
