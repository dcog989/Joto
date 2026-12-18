import { convertFileSrc } from "@tauri-apps/api/core";
import { normalizePath } from "./path";

interface SplitPath {
  root: string;
  segments: string[];
}

function splitPath(path: string): SplitPath {
  const normalized = normalizePath(path);
  let root = "/";
  let rest = normalized;

  if (/^[A-Za-z]:\//.test(normalized)) {
    root = normalized.slice(0, 3);
    rest = normalized.slice(3);
  } else if (normalized.startsWith("//")) {
    const parts = normalized.slice(2).split("/").filter(Boolean);
    if (parts.length >= 2) {
      root = `//${parts[0]}/${parts[1]}/`;
      rest = parts.slice(2).join("/");
    } else {
      root = "//";
      rest = parts.join("/");
    }
  } else {
    rest = normalized.replace(/^\/+/, "");
  }

  return { root, segments: rest.split("/") };
}

function normalizeSegments(parts: string[]): string[] {
  const resolved: string[] = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      resolved.pop();
    } else {
      resolved.push(part);
    }
  }
  return resolved;
}

/**
 * Normalizes a relative path against a base directory, collapsing '.' and '..'
 * segments while preserving the root (`/`, `C:/`, or `//server/share/`).
 */
function joinAndNormalize(baseDir: string, relativePath: string): string {
  const base = baseDir ? splitPath(baseDir) : null;
  const rel = splitPath(relativePath);
  const root = base ? base.root : rel.root;
  const result = normalizeSegments([...(base ? base.segments : []), ...rel.segments]).join("/");
  return result ? `${root}${result}` : root;
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function decodePath(src: string): string {
  try {
    return decodeURIComponent(src);
  } catch {
    return src;
  }
}

const STATIC_PATH_RE = /(?:^|\/)(?:\.\.?\/)+static\/(.+)$/;

/**
 * Resolves an image `src` attribute from markdown to a value usable in an
 * `<img>` tag. Remote/data URIs pass through unchanged, `static/` references
 * map to the web root, and local paths are resolved against `baseDir` and
 * converted to a Tauri asset URL.
 */
export function resolveImageSrc(src: string, baseDir: string): string {
  if (!src || /^(?:(?:https?|data|blob|asset|tauri):|\/\/)/i.test(src)) return src;

  // comrak percent-encodes spaces and non-ASCII characters in hrefs.
  const clean = decodePath(src).replace(/\\/g, "/");

  const staticMatch = STATIC_PATH_RE.exec(clean);
  if (staticMatch) {
    return `/${staticMatch[1]}`;
  }

  const isAbsolute = clean.startsWith("/") || /^[a-zA-Z]:/.test(clean);
  if (!isAbsolute && !baseDir) return src;

  const resolved = isAbsolute ? joinAndNormalize("", clean) : joinAndNormalize(baseDir, clean);
  return isTauriRuntime() ? convertFileSrc(resolved) : resolved;
}
