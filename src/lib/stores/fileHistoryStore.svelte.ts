import { callBackend } from "$lib/utils/backend";
import { getCurrentTimestamp } from "$lib/utils/date";
import { AppError } from "$lib/utils/errorHandling";
import { settingsState } from "./settingsState.svelte";

export const fileHistoryStore = $state({
  files: [] as string[],
  isLoaded: false,
});

export async function loadFileHistory(force = false): Promise<boolean> {
  if (fileHistoryStore.isLoaded && !force) return true;

  try {
    const files = await callBackend("get_file_history", {}, "Database:Init");
    fileHistoryStore.files = files.slice(0, settingsState.fileHistoryLimit);
    fileHistoryStore.isLoaded = true;
    return true;
  } catch (err) {
    // Leave isLoaded false so opening the history again retries.
    AppError.handle("Database:Init", err, { showToast: true });
    return false;
  }
}

export async function addToFileHistory(path: string) {
  const timestamp = getCurrentTimestamp();

  // Optimistic UI update
  fileHistoryStore.files = [path, ...fileHistoryStore.files.filter((f) => f !== path)].slice(
    0,
    settingsState.fileHistoryLimit,
  );

  await callBackend("add_to_file_history", { path, lastOpened: timestamp }, "Database:Init", undefined, {
    ignore: true,
  });
}

export async function removeFromFileHistory(path: string): Promise<boolean> {
  const index = fileHistoryStore.files.indexOf(path);
  if (index === -1) return true;

  fileHistoryStore.files = fileHistoryStore.files.filter((f) => f !== path);
  try {
    await callBackend("remove_from_file_history", { path }, "Database:Init");
    return true;
  } catch (err) {
    if (!fileHistoryStore.files.includes(path)) {
      const restored = [...fileHistoryStore.files];
      restored.splice(Math.min(index, restored.length), 0, path);
      fileHistoryStore.files = restored;
    }
    AppError.handle("Database:Init", err, { showToast: true });
    return false;
  }
}

export async function clearFileHistory() {
  const previous = fileHistoryStore.files;
  fileHistoryStore.files = [];
  try {
    await callBackend("clear_file_history", {}, "Database:Init");
  } catch (err) {
    fileHistoryStore.files = previous;
    throw err;
  }
}

export function pruneFileHistory(paths: string[]) {
  const removed = new Set(paths);
  fileHistoryStore.files = fileHistoryStore.files.filter((f) => !removed.has(f));
}

/** Drop the history entries at or inside `path` (a deleted file or folder). */
export async function pruneFileHistoryUnder(path: string): Promise<void> {
  const prefix = `${path}/`;
  const doomed = fileHistoryStore.files.filter((f) => f === path || f.startsWith(prefix));
  await Promise.all(doomed.map((f) => removeFromFileHistory(f)));
}

/** Rewrite the history entries at or inside `oldPath` to the matching path under `newPath`. */
export async function retargetFileHistoryUnder(oldPath: string, newPath: string): Promise<void> {
  const prefix = `${oldPath}/`;
  const affected = fileHistoryStore.files.filter((f) => f === oldPath || f.startsWith(prefix));
  await Promise.all(
    affected.map(async (old) => {
      const next = old === oldPath ? newPath : `${newPath}/${old.slice(prefix.length)}`;
      if (next === old) return;
      if (!(await removeFromFileHistory(old))) return;
      await addToFileHistory(next);
    }),
  );
}
