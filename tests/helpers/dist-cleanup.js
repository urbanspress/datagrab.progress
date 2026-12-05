// What this file does: Prunes temporary `dist/verify-*` scratch folders after verification passes (exit 0), leaving numbered release directories intact.
// What happens if deleted: Verification scripts will no longer auto-clean temporary `dist/verify-*` scratch folders from `dist/`.
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * Remove temporary `verify-*` scratch entries inside `distDir` while preserving
 * real numbered release directories (e.g. `v1.6.7`, `v1.6.8`, `v1.6.9-devtools`).
 */
export async function pruneVerifyScratchDirs(distDir) {
  let entries;
  try {
    entries = await readdir(distDir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === "ENOENT") return [];
    throw err;
  }
  const removed = [];
  for (const entry of entries) {
    if (!entry.name.startsWith("verify-")) continue;
    await rm(join(distDir, entry.name), { recursive: true, force: true });
    removed.push(entry.name);
  }
  return removed.sort();
}
