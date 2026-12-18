const ABBREVIATIONS = new Set([
  "mr",
  "mrs",
  "ms",
  "dr",
  "prof",
  "sr",
  "jr",
  "st",
  "vs",
  "etc",
  "fig",
  "no",
  "vol",
  "dept",
  "est",
  "inc",
  "ltd",
  "co",
  "corp",
  "approx",
]);
const DOUBLE_QUOTES = new Set(['"', "“", "”"]);
const SINGLE_QUOTES = new Set(["'", "’"]);

function isLetterOrDigit(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char);
}

function endsWithAbbreviation(text: string): boolean {
  const match = /[A-Za-z.]+$/.exec(text);
  if (!match) return false;
  const token = match[0];
  if (token.includes(".")) {
    // Dotted forms like "e.g" or "U.S"; an ellipsis ("Wait..") is not an abbreviation.
    return /^(?:[A-Za-z]{1,2}\.)+[A-Za-z]{1,2}$/.test(token);
  }
  return token.length === 1 || ABBREVIATIONS.has(token.toLowerCase());
}

export function tokenizeSentences(text: string): string[] {
  const chars = Array.from(text);
  const sentences: string[] = [];
  let current = "";
  let inQuote = false;

  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    const prev = chars[i - 1] ?? "";
    const next = chars[i + 1] ?? "";
    current += char;

    if (DOUBLE_QUOTES.has(char)) {
      inQuote = !inQuote;
      continue;
    }
    if (SINGLE_QUOTES.has(char)) {
      const opensQuote = !inQuote && isLetterOrDigit(next) && (!prev || /\s|[([{“"]/.test(prev));
      const closesQuote =
        inQuote && (isLetterOrDigit(prev) || /[.!?]/.test(prev)) && (!next || /\s|[)\]}.,!?;:”"]/.test(next));
      if (opensQuote || closesQuote) inQuote = !inQuote;
      continue;
    }
    if (!inQuote && /[.!?]/.test(char)) {
      if (!next || /\s/.test(next)) {
        if (char === "." && endsWithAbbreviation(current.slice(0, -1))) {
          continue;
        }
        sentences.push(current.trim());
        current = "";
      }
    }
  }
  if (current.trim()) sentences.push(current.trim());
  return sentences.filter((s) => s.length > 0);
}

const STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "do",
  "does",
  "did",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "must",
  "shall",
  "can",
  "need",
  "dare",
  "ought",
  "used",
  "to",
  "of",
  "in",
  "for",
  "on",
  "with",
  "at",
  "by",
  "from",
  "as",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "between",
  "under",
  "again",
  "further",
  "then",
  "once",
  "here",
  "there",
  "when",
  "where",
  "why",
  "how",
  "all",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "just",
  "also",
  "now",
  "i",
  "me",
  "my",
  "myself",
  "we",
  "our",
  "ours",
  "ourselves",
  "you",
  "your",
  "yours",
  "yourself",
  "yourselves",
  "he",
  "him",
  "his",
  "himself",
  "she",
  "her",
  "hers",
  "herself",
  "it",
  "its",
  "itself",
  "they",
  "them",
  "their",
  "theirs",
  "themselves",
  "what",
  "which",
  "who",
  "whom",
  "this",
  "that",
  "these",
  "those",
  "am",
  "having",
  "doing",
  "because",
  "until",
  "while",
  "about",
  "against",
  "any",
  "both",
  "down",
  "up",
  "out",
  "off",
  "over",
  "get",
  "got",
  "go",
  "went",
  "come",
  "came",
  "say",
  "said",
  "make",
  "made",
  "take",
  "took",
  "see",
  "saw",
  "know",
  "knew",
  "think",
  "thought",
  "want",
  "like",
  "use",
  "find",
  "give",
  "tell",
  "try",
  "call",
  "keep",
  "let",
  "put",
  "seem",
  "help",
  "show",
  "hear",
  "play",
  "run",
  "move",
  "live",
  "believe",
  "hold",
  "bring",
  "happen",
  "write",
  "provide",
  "sit",
  "stand",
  "lose",
  "pay",
  "meet",
  "include",
  "continue",
  "set",
  "learn",
  "change",
  "lead",
  "understand",
  "watch",
  "follow",
  "stop",
  "create",
  "speak",
  "read",
  "allow",
  "add",
  "spend",
  "grow",
  "open",
  "walk",
  "win",
  "offer",
  "remember",
  "love",
  "consider",
  "appear",
  "buy",
  "wait",
  "serve",
  "die",
  "send",
  "expect",
  "build",
  "stay",
  "fall",
  "cut",
  "reach",
  "kill",
  "remain",
  "suggest",
  "raise",
  "pass",
  "sell",
  "require",
  "report",
  "decide",
  "pull",
  "however",
  "yet",
  "still",
  "even",
]);

function getContentWords(sentence: string): Set<string> {
  return new Set(
    sentence
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w)),
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) {
    if (b.has(w)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

const FENCE_RE = /^\s*(```|~~~)/;
const FRONTMATTER_RE = /^(---|\+\+\+|;;;)\s*$/;
const STRUCTURAL_LINE_RE = /^\s{0,3}(?:#{1,6}(?:\s|$)|>|[-*+]\s|\d+\.\s|\||<(?:[A-Za-z!/])|(?:[-*_]{3,}\s*$))/;
const INDENTED_CODE_RE = /^(?: {4}|\t)/;

function transformProseBlock(block: string): string {
  const normalized = block.replace(/\s+/g, " ").trim();
  const sentences = tokenizeSentences(normalized);
  if (sentences.length < 3) return block;

  const THRESHOLD = 0.25;
  const MIN_PARAGRAPH_SIZE = 2;

  const words = sentences.map(getContentWords);
  const paragraphs: string[][] = [[sentences[0]]];

  for (let i = 1; i < sentences.length; i++) {
    const sim = jaccardSimilarity(words[i - 1], words[i]);
    const currentParaSize = paragraphs[paragraphs.length - 1].length;

    if (sim < THRESHOLD && currentParaSize >= MIN_PARAGRAPH_SIZE) {
      paragraphs.push([]);
    }
    paragraphs[paragraphs.length - 1].push(sentences[i]);
  }

  if (paragraphs.length === 1) {
    const mid = Math.ceil(sentences.length / 2);
    return `${sentences.slice(0, mid).join(" ")}\n\n${sentences.slice(mid).join(" ")}`;
  }

  return paragraphs.map((p) => p.join(" ")).join("\n\n");
}

export function smartParagraphs(text: string): string {
  if (!text.trim()) return text;

  const lines = text.split("\n");
  const output: string[] = [];
  let prose: string[] = [];
  let inFence = false;
  let frontmatterMarker: string | null = null;
  let inBraceFrontmatter = false;

  const flushProse = () => {
    if (prose.length === 0) return;
    output.push(transformProseBlock(prose.join("\n")));
    prose = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (inFence) {
      output.push(line);
      if (FENCE_RE.test(line)) inFence = false;
      continue;
    }
    if (frontmatterMarker) {
      output.push(line);
      if (line.trim() === frontmatterMarker) frontmatterMarker = null;
      continue;
    }
    if (inBraceFrontmatter) {
      output.push(line);
      if (line.trim() === "}") inBraceFrontmatter = false;
      continue;
    }
    if (i === 0 && FRONTMATTER_RE.test(line)) {
      frontmatterMarker = line.trim();
      output.push(line);
      continue;
    }
    if (i === 0 && line.trimStart().startsWith("{")) {
      inBraceFrontmatter = true;
      output.push(line);
      continue;
    }
    if (FENCE_RE.test(line)) {
      flushProse();
      inFence = true;
      output.push(line);
      continue;
    }
    if (!line.trim() || STRUCTURAL_LINE_RE.test(line) || INDENTED_CODE_RE.test(line)) {
      flushProse();
      output.push(line);
      continue;
    }
    prose.push(line);
  }
  flushProse();

  return output.join("\n");
}
