import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "@-/com.leonsilicon.zami.paths";
import { afterAll, describe, expect, test } from "vite-plus/test";
import {
  approvalCode,
  approvalProblem,
  failureExcerpt,
  findSecrets,
  jobsFor,
  parseCommand,
  passedCount,
  plainLog,
  runTestOnCi,
  secretIn,
  takeSnapshot,
  workflowProblem,
} from "#test-on-ci";

const files = [
  "apps/zami/.maestro/smoke.yaml",
  "packages/com/leonsilicon/zami/shell/__tests__/bridge.test.ts",
];
const jobs = (...args: string[]) => jobsFor(parseCommand(args), files);

describe("test on CI: choosing tests", () => {
  test("passes names on to the workflow that runs them", () => {
    expect(jobs("unit", "bridge", "--name", "deep links")[0]).toMatchObject({
      workflow: "zami-ci.yml",
      inputs: { tests: "bridge", name: "deep links" },
    });
    expect(jobs("unit")[0]?.inputs).toEqual({ tests: "all" });
    expect(jobs("android", "smoke")[0]?.inputs).toEqual({ flows: "smoke" });
    expect(jobs("ios", "smoke")[0]?.inputs).toEqual({ platform: "ios", flows: "smoke" });
    expect(jobs("all").map((job) => job.workflow)).toEqual([
      "zami-ci.yml",
      "zami-maestro.yml",
      "zami-maestro.yml",
    ]);
  });

  test("refuses a name that matches nothing, which the workflow could pass without running", () => {
    expect(() => jobs("unit", "bridge", "nothing")).toThrow(/nothing/);
    expect(() => jobs("android", "nothing")).toThrow(/nothing/);
    expect(() => jobs("ios", "nothing")).toThrow(/nothing/);
  });

  test("refuses what a shell on the runner would read as more than a name", () => {
    expect(() => parseCommand(["android", "smoke;id"])).toThrow(/Not a test file/);
    expect(() => parseCommand(["unit", "a b"])).toThrow(/Not a test file/);
  });

  test("refuses unknown suites and no suite", () => {
    expect(() => parseCommand(["everything"])).toThrow(/no suite/);
    expect(() => parseCommand([])).toThrow(/Usage/);
  });

  test("exits 2 when it starts nothing", async () => {
    expect(await runTestOnCi(["everything"])).toBe(2);
  });
});

describe("test on CI: the snapshot", () => {
  const root = mkdtempSync(join(tmpdir(), "zami-test-on-ci-test-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=Dev", "-c", "user.email=dev@home.invalid", ...args], {
      cwd: root,
      encoding: "utf8",
    });
  const write = (path: string, text: string): void => writeFileSync(join(root, path), text);

  git("init", "-q", "-b", "trunk");
  mkdirSync(join(root, "ignored"));
  write(".gitignore", "ignored/\n");
  write("ignored/file", "ignored\n");
  write("edited", "one\n");
  write("removed", "one\n");
  git("add", ".");
  git("commit", "-qm", "Pushed");
  git("update-ref", "refs/remotes/origin/trunk", "HEAD");
  const base = git("rev-parse", "HEAD").trim();
  write("unpushed", "first try\n");
  git("add", ".");
  git("commit", "-qm", "Not pushed");
  write("unpushed", "committed\n");
  git("commit", "-qam", "Not pushed either");
  write("staged", "staged\n");
  git("add", "staged");
  write("edited", "two\n");
  rmSync(join(root, "removed"));
  write("untracked", "untracked\n");

  test("takes tracked files as they are on disk and leaves the checkout alone", () => {
    const state = (): string[] => [
      git("status", "--porcelain=v2", "--branch"),
      git("diff", "--cached"),
      git("for-each-ref"),
      git("stash", "list"),
    ];
    const before = state();
    const index = readFileSync(join(root, ".git/index"));
    const snapshot = takeSnapshot(root);
    expect(readFileSync(join(root, ".git/index")).equals(index)).toBe(true);
    expect(state()).toEqual(before);

    expect(snapshot.changed).toEqual([
      { status: "M", path: "edited" },
      { status: "D", path: "removed" },
      { status: "A", path: "staged" },
      { status: "A", path: "unpushed" },
    ]);
    expect(snapshot.untracked).toEqual(["untracked"]);
    expect(git("show", `${snapshot.commit}:edited`)).toBe("two\n");
  });

  test("publishes neither unpushed history nor the developer's address", () => {
    const { commit } = takeSnapshot(root);
    expect(git("log", "--format=%P|%an|%ae|%ce", "-1", commit).trim()).toBe(
      `${base}|test-on-ci|test-on-ci@zami.invalid|test-on-ci@zami.invalid`,
    );
  });

  test("finds secrets by line, in added lines and by file name, without showing them", () => {
    const token = `ghp_${"a1".repeat(18)}`;
    write("edited", `two\n++ b/elsewhere\n${token}\n`);
    write("key.p8", "\0");
    git("add", "key.p8");
    const found = findSecrets(root, takeSnapshot(root));
    expect(found).toEqual([
      "key.p8: the kind of file that holds secrets",
      "edited:3: a GitHub token",
    ]);
  });
});

describe("test on CI: secrets", () => {
  test("knows tokens, keys and values named like secrets", () => {
    for (const line of [
      `-----BEGIN ${"PRIVATE KEY"}-----`,
      `https://me:${"hunter22"}@example.com`,
      `${"api"}Key: "k3jh45kjh34k5jh"`,
      `ASC_${"SECRET"}=k3jh45kjh34k5jh34`,
      `AKIA${"ABCDEFGH12345678"}`.split("").join("\0"),
    ]) {
      expect(secretIn(line), line).toBeDefined();
    }
  });

  test("leaves ordinary code alone", () => {
    for (const line of [
      "const token = await readToken(store1);",
      'token: "example-token-123456"',
      "GH_TOKEN: ${{ github.token }}",
      "uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1",
    ]) {
      expect(secretIn(line), line).toBeUndefined();
    }
  });
});

describe("test on CI: approval", () => {
  const snapshot = {
    commit: "c",
    tree: "t",
    base: "b",
    files,
    changed: [],
    untracked: [],
    dirtySubmodules: [],
  };
  const now = Date.UTC(2026, 11, 28);
  const code = approvalCode(snapshot, jobs("unit"), now / 1000);

  test("covers one snapshot and one choice of tests, for a day", () => {
    expect(approvalProblem(code, snapshot, jobs("unit"), now + 1000)).toBeUndefined();
    expect(approvalProblem(code, { ...snapshot, tree: "u" }, jobs("unit"), now)).toMatch(/other/);
    expect(approvalProblem(code, snapshot, jobs("check"), now)).toMatch(/other/);
    expect(approvalProblem("yes", snapshot, jobs("unit"), now)).toMatch(/other/);
    expect(approvalProblem(code, snapshot, jobs("unit"), now + 25 * 3_600_000)).toMatch(/old/);
  });
});

describe("test on CI: the workflows", () => {
  const job = jobs("unit")[0]!;
  const workflow = (name: string): string =>
    readFileSync(join(repoRoot(import.meta.dirname), ".github/workflows", name), "utf8");

  test("this checkout's workflows can be started", () => {
    const named = jobs("unit", "--name", "x")[0]!;
    expect(workflowProblem(workflow("zami-ci.yml"), named, true)).toBeUndefined();
    const flows = jobs("ios", "smoke")[0]!;
    expect(workflowProblem(workflow("zami-maestro.yml"), flows, true)).toBeUndefined();
  });

  test("refuses the macOS runner unless the repository is public", () => {
    const flows = jobs("ios")[0]!;
    expect(workflowProblem(workflow("zami-maestro.yml"), flows, false)).toMatch(/cost money/);
  });

  test("refuses other runners, secrets, called workflows and missing inputs", () => {
    const yaml = workflow("zami-ci.yml");
    expect(workflowProblem(yaml.replace("ubuntu-latest", "xcode-27-xlarge"), job, true)).toMatch(
      /runners/,
    );
    expect(workflowProblem(`${yaml}\n# \${{ secrets.KEY }}`, job, true)).toMatch(/secrets/);
    expect(workflowProblem(workflow("zami-testflight.yml"), job, true)).toBeDefined();
    expect(workflowProblem(yaml.replace("      tests:", "      other:"), job, true)).toMatch(
      /trunk/,
    );
  });
});

describe("test on CI: reading logs", () => {
  const stamp = "2026-12-28T16:11:39.0010133Z ";
  const log = (...lines: string[]): string =>
    plainLog(lines.map((line) => stamp + line).join("\n"));

  test("counts only tests that passed", () => {
    const summary = "\u001B[2m      Tests \u001B[22m \u001B[1m\u001B[32m156 passed\u001B[39m (156)";
    expect(passedCount(log(summary), "zami-ci.yml")).toBe(156);
    expect(passedCount(log("      Tests  2 skipped | 3 passed (5)"), "zami-ci.yml")).toBe(3);
    expect(passedCount(log("      Tests  156 skipped (156)"), "zami-ci.yml")).toBe(0);
    const maestro = "Maestro on android (emulator-5554): 3 passed, 0 failed";
    expect(passedCount(log(maestro), "zami-maestro.yml")).toBe(3);
    const iphone = "Maestro on ios (frostline): 1 passed, 2 failed";
    expect(passedCount(log(iphone), "zami-maestro.yml")).toBe(0);
  });

  test("shows the failed step from its list of failures", () => {
    const excerpt = failureExcerpt(
      log(
        "##[group]Run vp run typecheck",
        "fine",
        "##[group]Run vp run test",
        "passing noise",
        "⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
        " FAIL  a.test.ts > adds",
        "AssertionError: expected 1 to be 2",
        "##[error]Process completed with exit code 1.",
        "##[group]Run actions/upload-artifact",
        "later",
      ),
    );
    expect(excerpt.split("\n")).toEqual([
      "⎯⎯⎯ Failed Tests 1 ⎯⎯⎯",
      " FAIL  a.test.ts > adds",
      "AssertionError: expected 1 to be 2",
      "##[error]Process completed with exit code 1.",
    ]);
  });
});
