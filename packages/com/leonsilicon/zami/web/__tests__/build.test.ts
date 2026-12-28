// What a cached web build is made from: the tree the codemods change, the lock around it and
// the builds that are kept.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vite-plus/test";
// Flatcap resolves names to case-sensitive paths, but npm names use lowercase.
// oxlint-disable-next-line flatcap/no-unresolved-imports
import { zamTree } from "@-/com.github.az4521.zam";
import { repoRoot } from "@-/com.leonsilicon.zami.paths";
import { exportTree, pruneBuilds } from "#build";
import { withLock } from "#lock";

const temp = mkdtempSync(join(tmpdir(), "zami-web-"));
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const root = repoRoot();
const entries = zamTree(root).filter(({ path }) => ["LICENSE", "package.json"].includes(path));

test("a file a codemod no longer changes is upstream's again", () => {
  const dir = join(temp, "patched");
  const license = join(dir, "LICENSE");
  assert.equal(exportTree(root, entries, dir, new Set(["LICENSE"])), 2);
  const upstream = readFileSync(license, "utf8");
  writeFileSync(license, "changed by a codemod");
  // Still a codemod's: written afresh for it to change.
  assert.equal(exportTree(root, entries, dir, new Set(["LICENSE"])), 1);
  writeFileSync(license, "changed by a codemod");
  // The codemod is gone.
  assert.equal(exportTree(root, entries, dir), 1);
  assert.equal(readFileSync(license, "utf8"), upstream);
  assert.equal(exportTree(root, entries, dir), 0);
});

test("what upstream removed goes, and what isn't the tree's stays", () => {
  const dir = join(temp, "removed");
  exportTree(root, entries, dir);
  mkdirSync(join(dir, "node_modules"));
  exportTree(
    root,
    entries.filter(({ path }) => path !== "LICENSE"),
    dir,
  );
  assert.equal(existsSync(join(dir, "LICENSE")), false);
  assert.equal(existsSync(join(dir, "package.json")), true);
  assert.equal(existsSync(join(dir, "node_modules")), true);
});

test("the builds that were used last are kept", () => {
  const dir = join(temp, "builds");
  for (const [age, name] of ["newest", "newer", "old", "older"].entries()) {
    mkdirSync(join(dir, name), { recursive: true });
    const used = new Date(Date.now() - age * 60_000);
    utimesSync(join(dir, name), used, used);
  }
  pruneBuilds(dir, 2);
  assert.deepEqual(readdirSync(dir).toSorted(), ["newer", "newest"]);
});

test("one at a time holds the lock, and it's given back after a failure", async () => {
  const lock = join(temp, "locks/lock");
  const order: string[] = [];
  let waited = 0;
  const first = withLock(lock, async () => {
    order.push("first in");
    await new Promise((resolve) => setTimeout(resolve, 50));
    order.push("first out");
    throw new Error("failed");
  });
  const second = withLock(
    lock,
    async () => order.push("second in"),
    () => waited++,
  );
  await assert.rejects(first, /failed/);
  await second;
  assert.deepEqual(order, ["first in", "first out", "second in"]);
  assert.equal(waited, 1);
  assert.equal(existsSync(lock), false);
});

test("a lock whose process has died is taken over", async () => {
  const lock = join(temp, "stale");
  mkdirSync(lock);
  const { pid } = spawnSync(process.execPath, ["-e", ""]);
  writeFileSync(join(lock, "pid"), String(pid));
  assert.equal(await withLock(lock, async () => "taken"), "taken");
});
