<script lang="ts">
import { _ } from "svelte-i18n";
import { contentSearchStore } from "$lib/stores/contentSearchStore.svelte";
import type { ContentMatch } from "$lib/types/api";
import { openFileAtLine } from "$lib/utils/fileSystem";
import { basename, dirname } from "$lib/utils/path";

let { root, query }: { root: string; query: string } = $props();

type Group = { path: string; folder: string; matches: ContentMatch[] };

// Matches arrive in walk order, so a Map preserves it instead of re-sorting by
// path, which would bury the files closest to the root.
let groups = $derived.by(() => {
  const byPath = new Map<string, Group>();
  for (const match of contentSearchStore.matches) {
    let group = byPath.get(match.path);
    if (!group) {
      group = {
        path: match.path,
        folder: dirname(match.path).slice(root.length).replace(/^\//, ""),
        matches: [],
      };
      byPath.set(match.path, group);
    }
    group.matches.push(match);
  }
  return [...byPath.values()];
});

// Split the snippet at the hit so it can be emphasised without HTML. A regex
// keeps the offsets in the original string when case folding changes lengths.
let highlight = $derived(new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"));

function segments(text: string): { value: string; hit: boolean }[] {
  const parts: { value: string; hit: boolean }[] = [];
  let from = 0;
  for (const match of text.matchAll(highlight)) {
    const at = match.index ?? 0;
    if (at > from) {
      parts.push({ value: text.slice(from, at), hit: false });
    }
    parts.push({ value: match[0], hit: true });
    from = at + match[0].length;
  }
  if (from < text.length) {
    parts.push({ value: text.slice(from), hit: false });
  }
  return parts;
}
</script>

<div class="custom-scrollbar h-full overflow-y-auto" role="list">
  {#each groups as group (group.path)}
    <div class="cs-file" title={group.path}>
      <span class="cs-file-name">{basename(group.path)}</span>
      {#if group.folder}
        <span class="cs-file-folder">{group.folder}</span>
      {/if}
    </div>
    {#each group.matches as match (match.line)}
      <button type="button" class="cs-row hover-surface" onclick={() => void openFileAtLine(match.path, match.line)}>
        <span class="cs-line">{match.line}</span>
        <span class="cs-text">
          {#each segments(match.text) as segment}
            {#if segment.hit}
              <mark class="cs-hit">{segment.value}</mark>
            {:else}
              {segment.value}
            {/if}
          {/each}
        </span>
      </button>
    {/each}
  {/each}

  {#if !contentSearchStore.loading && contentSearchStore.matches.length === 0}
    <div class="text-fg-muted flex h-12 items-center justify-center px-4 text-center text-ui-sm">
      {$_("fileTree.noContentMatch")}
    </div>
  {/if}
  {#if contentSearchStore.truncated}
    <div class="text-fg-muted cs-note">{$_("fileTree.contentSearchTruncated")}</div>
  {/if}
</div>

<style>
.cs-file {
  display: flex;
  align-items: baseline;
  gap: 0.375rem;
  padding: 0.375rem 0.75rem 0.125rem;
  font-size: 0.75rem;
  color: var(--text-secondary);
}

.cs-file-name {
  color: var(--text-primary);
  font-weight: 600;
  white-space: nowrap;
}

.cs-file-folder {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cs-row {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  width: 100%;
  padding: 0.125rem 0.75rem;
  font-size: 0.75rem;
  text-align: left;
  color: var(--text-secondary);
}

.cs-row:hover {
  background-color: var(--surface-hover);
}

.cs-line {
  flex-shrink: 0;
  min-width: 2ch;
  text-align: right;
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.cs-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
}

/* Same tokens as the editor's find matches (`--search-match-*` in variables.css). */
.cs-hit {
  border-radius: 2px;
  background-color: var(--search-match-bg);
  color: var(--search-match-fg);
}

.cs-note {
  padding: 0.5rem 0.75rem;
  font-size: 0.75rem;
}
</style>
