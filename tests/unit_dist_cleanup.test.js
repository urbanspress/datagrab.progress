// What this file does: Verifies that `pruneVerifyScratchDirs` removes `dist/verify-*` scratch entries while preserving numbered release directories.
// What happens if deleted: Automated regression coverage for `dist/verify-*` cleanup in DataGrab tests is lost.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pruneVerifyScratchDirs } from "./helpers/dist-cleanup.js";

test("pruneVerifyScratchDirs removes verify-* scratch entries and preserves numbered release directories", async () => {
  const scratchDist = await mkdtemp(join(tmpdir(), "datagrab-dist-cleanup-"));
  try {
    for (const relDir of ["v1.6.7", "v1.6.8", "v1.6.9-devtools"]) {
      await mkdir(join(scratchDist, relDir));
    }
    await mkdir(join(scratchDist, "verify-169-scratch"));
    await writeFile(join(scratchDist, "verify-169-scratch", "temp.txt"), "scratch");
    await writeFile(join(scratchDist, "verify-169-log.txt"), "log");

    const removed = await pruneVerifyScratchDirs(scratchDist);
    assert.deepEqual(removed, ["verify-169-log.txt", "verify-169-scratch"]);

    const remaining = (await readdir(scratchDist)).sort();
    assert.deepEqual(remaining, ["v1.6.7", "v1.6.8", "v1.6.9-devtools"]);
  } finally {
    await rm(scratchDist, { recursive: true, force: true });
  }
});
