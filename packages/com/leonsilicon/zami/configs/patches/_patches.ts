#!/usr/bin/env node
// Zami's changes to code it doesn't own, as jssg codemods (see README.md).
//
//   _patches generate [<codemod>...]   regenerate the bun patches of the npm codemods
//   _patches check                     every codemod still applies: the source ones to a
//                                      copy of their tree, the npm ones as current patches
//   _patches apply <source> <dir>      apply the codemods for <source> (a tree in the
//                                      repository, e.g. repos/com/github/az4521/Zam) to
//                                      the copy of it in <dir>
//
// Run from anywhere in the repository.
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
// Flatcap resolves names to case-sensitive paths, but npm names use lowercase.
// oxlint-disable-next-line flatcap/no-unresolved-imports
import { readZamFile } from "@-/com.github.az4521.zam";
import { repoRoot, ZAM_PATH } from "@-/com.leonsilicon.zami.paths";
import {
  applyCodemod,
  applySourceCodemods,
  discoverCodemods,
  runEach,
  type Codemod,
} from "#codemods";
import { checkNpmPatch, generateNpmPatch, npmCodemods } from "#npm";

const [command, ...args] = process.argv.slice(2);
const root = repoRoot();

/** Applies `codemod` to a copy of its target; returns the anchors upstream only reflowed. */
async function checkCodemod(codemod: Codemod): Promise<string[]> {
  const { target, bundles } = codemod.config;
  if (target.kind === "npm") {
    const problems = checkNpmPatch(root, codemod);
    if (problems.length > 0) throw new Error(problems.join("\n"));
    return [];
  }
  // Copy only the files it changes, using the pin for Zam.
  const copy = mkdtempSync(join(tmpdir(), `zami-patches-${codemod.name}-`));
  try {
    for (const { path } of bundles) {
      const file = join(copy, path);
      mkdirSync(dirname(file), { recursive: true });
      if (target.source === ZAM_PATH) writeFileSync(file, readZamFile(root, path));
      else cpSync(join(root, target.source, path), file);
    }
    return await applyCodemod(codemod, copy);
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

async function check(): Promise<number> {
  const codemods = discoverCodemods();
  // (Each runs on its files side by side too, so this many are a few times as many processes.)
  const results = await runEach(codemods, checkCodemod, 2);
  let failures = 0;
  for (const [index, result] of results.entries()) {
    const { name } = codemods[index]!;
    if (result.status === "fulfilled") {
      console.log(`ok    ${name}`);
      // Upstream reindented or rewrapped these: still applied, but refresh the anchors.
      for (const anchor of result.value) console.log(`      reflowed anchor: ${anchor}`);
    } else {
      failures++;
      const { message } = result.reason as Error;
      console.log(`FAIL  ${name}\n${message.replace(/^/gm, "      ")}`);
    }
  }
  return failures === 0 ? 0 : 1;
}

switch (command) {
  case "generate": {
    const codemods = npmCodemods().filter(
      (codemod) => args.length === 0 || args.includes(codemod.name),
    );
    for (const codemod of codemods) console.log(`Wrote ${await generateNpmPatch(root, codemod)}`);
    break;
  }
  case "check":
    process.exitCode = await check();
    break;
  case "apply": {
    const [source, dir] = args;
    if (source === undefined || dir === undefined) {
      console.error("Usage: _patches apply <source> <dir>");
      process.exit(1);
    }
    const applied = await applySourceCodemods(source, resolve(dir));
    console.log(`Applied ${applied.length} codemod(s) to ${dir}`);
    break;
  }
  default:
    console.error(`Unknown command "${command ?? ""}". Commands: generate, check, apply`);
    process.exit(1);
}
