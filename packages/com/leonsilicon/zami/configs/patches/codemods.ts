// Zami's changes to code it doesn't own, as jssg codemods (codemods/<name>/codemod.ts, with
// its patch.json): the way Haniverse patches its dependencies. A codemod reads the file as
// it is upstream and returns it changed, so the change is re-applied to each new upstream
// version instead of being a stored diff that stops applying. When a codemod no longer finds
// what it changes (its anchors drifted), it leaves the file as it was, and that fails loudly.
//
// Two kinds of target:
// - a source tree in the repository (upstream Zam's): applied to a copy of it at build time
//   (@-/com.leonsilicon.zami.web), so the tree in the repository stays exactly upstream's;
// - an npm package: turned into a bun patch (npm.ts), as Haniverse does.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { REFLOWED_PREFIX } from "@-/com.leonsilicon.zami.configs.patches.codemods";
import { parsePatchConfig, type PatchBundle, type PatchConfig } from "#patch-config";

export const CODEMODS_DIR = join(import.meta.dirname, "codemods");

export interface Codemod {
  /** Its directory's name. */
  name: string;
  dir: string;
  codemodPath: string;
  config: PatchConfig;
}

/** Every codemod (a directory with codemod.ts and patch.json), by name. */
export function discoverCodemods(dir = CODEMODS_DIR): Codemod[] {
  if (!existsSync(dir)) return [];
  const codemods: Codemod[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const codemodDir = join(dir, entry.name);
    const configPath = join(codemodDir, "patch.json");
    const codemodPath = join(codemodDir, "codemod.ts");
    if (!existsSync(configPath) || !existsSync(codemodPath)) continue;
    codemods.push({
      name: entry.name,
      dir: codemodDir,
      codemodPath,
      config: parsePatchConfig(readFileSync(configPath, "utf8"), configPath),
    });
  }
  return codemods.toSorted((a, b) => (a.name < b.name ? -1 : 1));
}

/** The codemods for the source tree at `source` (relative to the repository's root). */
export function sourceCodemods(source: string, dir = CODEMODS_DIR): Codemod[] {
  return discoverCodemods(dir).filter(
    (codemod) => codemod.config.target.kind === "source" && codemod.config.target.source === source,
  );
}

/**
 * Changes whenever one of `codemods` does, or what they're all written with (jssg.ts and
 * anchor.ts beside them): part of what a patched build is cached by.
 */
export function codemodsHash(codemods: Codemod[], dir = CODEMODS_DIR): string {
  const hash = createHash("sha256");
  const add = (from: string): void => {
    for (const name of readdirSync(from).toSorted()) {
      if (!name.endsWith(".ts") && !name.endsWith(".json")) continue;
      hash
        .update(name)
        .update("\0")
        .update(readFileSync(join(from, name)))
        .update("\0");
    }
  };
  if (existsSync(dir)) add(dir);
  for (const codemod of codemods) {
    hash.update(codemod.name).update("\0");
    add(codemod.dir);
  }
  return hash.digest("hex").slice(0, 16);
}

/** How many codemods run at once: each is a process of its own, and this isn't all there is. */
const CONCURRENCY = Math.max(2, Math.min(8, Math.floor(availableParallelism() / 2)));

/** `run` of every item, a few at a time; the results, or errors, in the items' order. */
export async function runEach<Item, Result>(
  items: readonly Item[],
  run: (item: Item) => Promise<Result>,
  concurrency = CONCURRENCY,
): Promise<PromiseSettledResult<Result>[]> {
  const results: PromiseSettledResult<Result>[] = [];
  let next = 0;
  const work = async (): Promise<void> => {
    for (let index = next++; index < items.length; index = next++) {
      [results[index]] = (await Promise.allSettled([run(items[index]!)])) as [
        PromiseSettledResult<Result>,
      ];
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, work));
  return results;
}

/** The results, or one error with every failure's message. */
function allOf<Result>(results: PromiseSettledResult<Result>[]): Result[] {
  const errors = results.flatMap((result) =>
    result.status === "rejected" ? [(result.reason as Error).message] : [],
  );
  if (errors.length > 0) throw new Error(errors.join("\n\n"));
  return results.map((result) => (result as PromiseFulfilledResult<Result>).value);
}

function codemodCli(): string {
  const require = createRequire(import.meta.url);
  return join(dirname(require.resolve("codemod/package.json")), "codemod");
}

/**
 * Runs one codemod on one file, in place. Returns the anchors it matched only with
 * whitespace ignored (upstream reindented or rewrapped them), to be refreshed.
 */
export async function runCodemod(
  codemod: Codemod,
  file: string,
  language: string,
): Promise<string[]> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      codemodCli(),
      "jssg",
      "run",
      "--target",
      file,
      "--language",
      language,
      "--allow-fs",
      "--allow-dirty",
      "--no-interactive",
      "--disable-analytics",
      codemod.codemodPath,
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  ).catch((error: Error & { stdout?: string; stderr?: string }) => {
    const output = `${error.stdout ?? ""}\n${error.stderr || error.message}`.trim();
    throw new Error(
      `codemod ${codemod.name} failed on ${file}:\n${output.split("\n").slice(-30).join("\n")}`,
      { cause: error },
    );
  });
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith(REFLOWED_PREFIX))
    .map((line) => line.slice(REFLOWED_PREFIX.length));
}

/**
 * Applies `codemod` to its bundles under `root` (a copy of its target), and fails when a
 * bundle is missing or comes out unchanged: upstream moved the file, or the codemod's
 * anchors no longer match it. Returns the anchors that matched only with whitespace ignored.
 */
export async function applyCodemod(codemod: Codemod, root: string): Promise<string[]> {
  const applied = await runEach(codemod.config.bundles, (bundle) =>
    applyToBundle(codemod, root, bundle),
  );
  return allOf(applied).flat();
}

async function applyToBundle(
  codemod: Codemod,
  root: string,
  bundle: PatchBundle,
): Promise<string[]> {
  const file = join(root, bundle.path);
  if (!existsSync(file)) {
    throw new Error(
      `codemod ${codemod.name}: ${bundle.path} isn't there any more. Upstream moved, renamed ` +
        `or removed it: update codemods/${codemod.name}/patch.json, or drop the bundle if the ` +
        `change is no longer needed.`,
    );
  }
  const before = readFileSync(file);
  const reflowed = await runCodemod(codemod, file, bundle.language);
  if (readFileSync(file).equals(before)) {
    throw new Error(
      `codemod ${codemod.name} changed nothing in ${bundle.path}: what it looks for has changed ` +
        `upstream. Re-read the file and update codemods/${codemod.name}/codemod.ts.`,
    );
  }
  return reflowed.map((anchor) => `${bundle.path}: ${anchor}`);
}

/**
 * Applies every codemod for `source` to the copy of that tree at `root`. The ones that change
 * the same file do so one after the other, by name; files are changed side by side.
 */
export async function applySourceCodemods(
  source: string,
  root: string,
  dir = CODEMODS_DIR,
): Promise<Codemod[]> {
  const codemods = sourceCodemods(source, dir);
  const byFile = new Map<string, { codemod: Codemod; bundle: PatchBundle }[]>();
  for (const codemod of codemods) {
    for (const bundle of codemod.config.bundles) {
      const changes = byFile.get(bundle.path);
      if (changes) changes.push({ codemod, bundle });
      else byFile.set(bundle.path, [{ codemod, bundle }]);
    }
  }
  // The files with the most to do first: one of them is what the rest wait for.
  const files = [...byFile.values()].toSorted((a, b) => b.length - a.length);
  const applied = await runEach(files, async (changes) => {
    for (const { codemod, bundle } of changes) await applyToBundle(codemod, root, bundle);
  });
  allOf(applied);
  return codemods;
}
