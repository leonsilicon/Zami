// A source codemod applied to a copy of its tree with jssg, and the loud failures when its
// target drifted.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, test } from "vite-plus/test";
import {
  applySourceCodemods,
  codemodsHash,
  discoverCodemods,
  runEach,
  sourceCodemods,
} from "#codemods";

const dir = mkdtempSync(join(tmpdir(), "zami-codemods-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const codemods = join(dir, "codemods");
mkdirSync(join(codemods, "fixture.greeting"), { recursive: true });
writeFileSync(
  join(codemods, "fixture.greeting/patch.json"),
  JSON.stringify({ source: "fixture", bundles: ["src/greeting.ts"] }),
);
writeFileSync(
  join(codemods, "fixture.greeting/codemod.ts"),
  `export default function codemod(root) {
  const source = root.root().text();
  if (source.includes("Zami")) return null;
  return source.replace('"Hello from Zam"', '"Hello from Zami"');
}
`,
);

function tree(content: string): string {
  const root = mkdtempSync(join(dir, "tree-"));
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src/greeting.ts"), content);
  return root;
}

test("codemods are found with their targets", () => {
  const found = discoverCodemods(codemods);
  assert.deepEqual(
    found.map((codemod) => [codemod.name, codemod.config.target]),
    [["fixture.greeting", { kind: "source", source: "fixture" }]],
  );
  assert.equal(sourceCodemods("fixture", codemods).length, 1);
  assert.equal(sourceCodemods("other", codemods).length, 0);
});

test("a source codemod changes the copy of its tree", async () => {
  const root = tree('export const greeting = "Hello from Zam";\n');
  await applySourceCodemods("fixture", root, codemods);
  assert.equal(
    readFileSync(join(root, "src/greeting.ts"), "utf8"),
    'export const greeting = "Hello from Zami";\n',
  );
});

test("a codemod whose anchor drifted fails instead of leaving the file unpatched", async () => {
  const root = tree('export const greeting = "Hi from Zam";\n');
  await assert.rejects(
    applySourceCodemods("fixture", root, codemods),
    /changed nothing in src\/greeting\.ts/,
  );
});

test("a codemod whose file is gone fails", async () => {
  const root = mkdtempSync(join(dir, "tree-"));
  await assert.rejects(
    applySourceCodemods("fixture", root, codemods),
    /src\/greeting\.ts isn't there any more/,
  );
});

test("codemods of one file run in turn, and every failure is reported", async () => {
  const dirs = join(dir, "chained");
  for (const [name, from, to] of [
    ["fixture.1", "one", "two"],
    ["fixture.2", "two", "three"],
    ["fixture.3", "nowhere", "else"],
    ["fixture.4", "nor here", "either"],
  ]) {
    mkdirSync(join(dirs, name!), { recursive: true });
    const last = name === "fixture.4" ? "src/other.ts" : "src/greeting.ts";
    const bundles = [last];
    writeFileSync(
      join(dirs, name!, "patch.json"),
      JSON.stringify({ source: name! < "fixture.3" ? "chain" : "drift", bundles }),
    );
    writeFileSync(
      join(dirs, name!, "codemod.ts"),
      `export default (root) => root.root().text().replace("${from}", "${to}");\n`,
    );
  }
  const root = tree('export const count = "one";\n');
  writeFileSync(join(root, "src/other.ts"), "export {};\n");
  await applySourceCodemods("chain", root, dirs);
  assert.match(readFileSync(join(root, "src/greeting.ts"), "utf8"), /"three"/);
  await assert.rejects(applySourceCodemods("drift", root, dirs), (error: Error) => {
    assert.match(error.message, /fixture\.3 changed nothing/);
    assert.match(error.message, /fixture\.4 changed nothing/);
    return true;
  });
});

test("what's run a few at a time comes back in order, errors and all", async () => {
  let running = 0;
  let most = 0;
  const results = await runEach(
    [30, 1, 20, 5],
    async (wait) => {
      most = Math.max(most, ++running);
      await new Promise((resolve) => setTimeout(resolve, wait));
      running--;
      if (wait === 20) throw new Error("no");
      return wait;
    },
    2,
  );
  assert.equal(most, 2);
  assert.deepEqual(
    results.map((result) => (result.status === "fulfilled" ? result.value : "failed")),
    [30, 1, "failed", 5],
  );
});

test("the hash follows what the codemods share, not only the codemods", () => {
  const found = discoverCodemods(codemods);
  const before = codemodsHash(found, codemods);
  writeFileSync(join(codemods, "shared.ts"), "export const version = 1;\n");
  const after = codemodsHash(found, codemods);
  assert.notEqual(after, before);
  assert.equal(codemodsHash(found, codemods), after);
});
