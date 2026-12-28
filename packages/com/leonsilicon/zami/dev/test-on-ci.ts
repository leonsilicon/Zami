// `vpx _test-on-ci`: sends this checkout's code to a temporary branch, starts the existing
// CI workflows on it, waits, and reports. Only Node's own modules are imported, so it works
// in a worktree without node_modules.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify, stripVTControlCharacters } from "node:util";

const REPO = "leonsilicon/Zami";
const BRANCH_PREFIX = "test-on-ci/";
/** How long a yes stays good: long enough for an answer, too short to keep for later. */
const APPROVAL_HOURS = 24;

const USAGE = `Usage: vpx _test-on-ci <suite> [names…] [options]
(without node_modules: node packages/com/leonsilicon/zami/dev/_test-on-ci.ts …)

  check                    everything Zami CI runs: format, lint, types, unit tests, codemods, bundle
  unit [files…]            only the unit tests, or the test files whose path contains one of these
  android [flows…]         the Maestro flows on an Android emulator: the suite, or these flows
  ios [flows…]             the same flows on an iPhone, on Linux in Frostline; GitHub's macOS
                           runner first builds the app if its native code changed
  all                      check, android and ios

  --name <regex>           with unit: only tests whose name matches
  --dry-run                show what would run and be sent, and start nothing
  --leon-approved <code>   start the run Leon approved; --dry-run prints the code
  --timeout <minutes>      give up, and cancel the run, after this long (default 15, android 45, ios 120)`;

/** A mistake in the command, or a run it won't start: exit code 2. */
class Refusal extends Error {}

export interface Job {
  workflow: "zami-ci.yml" | "zami-maestro.yml";
  inputs: Record<string, string>;
  /** What it runs, for Leon. */
  what: string;
  estimate: string;
  timeoutMinutes: number;
}

export interface Command {
  suite: string;
  names: string[];
  namePattern?: string;
  dryRun: boolean;
  approval?: string;
  timeoutMinutes?: number;
}

export function parseCommand(args: string[]): Command {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        name: { type: "string" },
        "dry-run": { type: "boolean", default: false },
        "leon-approved": { type: "string" },
        timeout: { type: "string" },
      },
    });
  } catch (error) {
    throw new Refusal(`${(error as Error).message}\n\n${USAGE}`);
  }
  const { values, positionals } = parsed;
  const [suite, ...names] = positionals;
  if (suite === undefined) throw new Refusal(USAGE);
  if (!["check", "unit", "android", "ios", "all"].includes(suite)) {
    throw new Refusal(`There is no suite ${suite}.\n\n${USAGE}`);
  }
  if (names.length > 0 && !["unit", "android", "ios"].includes(suite)) {
    throw new Refusal(`${suite} takes no names; use unit, android or ios to choose tests.`);
  }
  // They reach a shell on the runner, split at spaces.
  const odd = names.find((name) => !/^[\w@.+/][\w@.+/-]*$/.test(name));
  if (odd !== undefined) throw new Refusal(`Not a test file or flow name: ${odd}`);
  if (values.name !== undefined && (suite !== "unit" || !/^[^\r\n]+$/.test(values.name))) {
    throw new Refusal("--name goes with unit and takes a one-line pattern.");
  }
  const timeoutMinutes = values.timeout === undefined ? undefined : Number(values.timeout);
  if (timeoutMinutes !== undefined && !(timeoutMinutes > 0)) {
    throw new Refusal(`--timeout takes minutes, not ${values.timeout}`);
  }
  return {
    suite,
    names,
    namePattern: values.name,
    dryRun: values["dry-run"],
    approval: values["leon-approved"],
    timeoutMinutes,
  };
}

/**
 * The workflow runs a command stands for. Every name must match something in `files`:
 * Vitest passes when one of two names matches nothing, which would hide a test that never ran.
 */
export function jobsFor(command: Command, files: string[]): Job[] {
  const { suite, names, namePattern } = command;
  const jobs: Job[] = [];
  if (suite === "check" || suite === "all") {
    jobs.push({
      workflow: "zami-ci.yml",
      inputs: {},
      what: "all of Zami CI (format, lint, types, unit tests, codemods, bundle)",
      estimate: "1 to 2 minutes",
      timeoutMinutes: 15,
    });
  }
  if (suite === "unit") {
    const tests = files.filter((file) => /\/__tests__\/[^/]+\.test\.ts$/.test(file));
    for (const name of names) {
      if (!tests.some((file) => file.includes(name))) {
        throw new Refusal(`No test file in what would be sent has ${name} in its path.`);
      }
    }
    const which = names.length > 0 ? `the unit tests in ${names.join(", ")}` : "all unit tests";
    jobs.push({
      workflow: "zami-ci.yml",
      inputs: {
        tests: names.length > 0 ? names.join(" ") : "all",
        ...(namePattern === undefined ? {} : { name: namePattern }),
      },
      what: namePattern === undefined ? which : `${which} whose name matches ${namePattern}`,
      estimate: "about 1 minute",
      timeoutMinutes: 15,
    });
  }
  const onFlows = names.length > 0 ? `the Maestro flows ${names.join(", ")}` : "the Maestro suite";
  const flows: Record<string, string> = names.length > 0 ? { flows: names.join(" ") } : {};
  if (suite === "android" || suite === "ios") {
    for (const name of names) {
      const flow = `apps/zami/.maestro/${name.replace(/\.yaml$/, "")}.yaml`;
      if (!files.includes(flow)) throw new Refusal(`What would be sent has no ${flow}.`);
    }
  }
  if (suite === "android" || suite === "all") {
    jobs.push({
      workflow: "zami-maestro.yml",
      inputs: flows,
      what: `${onFlows} on an Android emulator`,
      estimate: "8 to 11 minutes",
      timeoutMinutes: 45,
    });
  }
  if (suite === "ios" || suite === "all") {
    jobs.push({
      workflow: "zami-maestro.yml",
      inputs: { platform: "ios", ...flows },
      what: `${onFlows} on an iPhone in Frostline`,
      estimate:
        "15 to 20 minutes, after 10 to 15 minutes to build the app if its native code changed",
      timeoutMinutes: 120,
    });
  }
  return jobs;
}

// Git, without the index refreshes that would write to the checkout's own index.
function git(root: string, args: string[], env: Record<string, string> = {}): Buffer {
  const inherited = { ...process.env };
  for (const name of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_PREFIX"]) {
    delete inherited[name];
  }
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: root,
    env: { ...inherited, GIT_OPTIONAL_LOCKS: "0", ...env },
    maxBuffer: 1024 ** 3,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

const gitText = (root: string, args: string[], env?: Record<string, string>): string =>
  git(root, args, env).toString().trim();

const gitList = (root: string, args: string[]): string[] =>
  git(root, args).toString().split("\0").filter(Boolean);

export interface Snapshot {
  commit: string;
  tree: string;
  /** The commit of `upstream` it's compared with, and its only parent. */
  base: string;
  /** Every file in it. */
  files: string[];
  /** What differs from `base`: everything the push makes public. */
  changed: { status: string; path: string }[];
  untracked: string[];
  /** Submodules with edits of their own, which only their repository could carry. */
  dirtySubmodules: string[];
}

/**
 * Commits the tracked files as they are on disk, through a copy of the index, so the working
 * copy, index, stash and branch stay as they are. The one parent is the newest commit shared
 * with `upstream`: commits that aren't pushed go as their combined result, so nothing that
 * only their history or messages hold is published.
 */
export function takeSnapshot(root: string, upstream = "refs/remotes/origin/trunk"): Snapshot {
  const base = gitText(root, ["merge-base", "HEAD", upstream]);
  const dir = mkdtempSync(join(tmpdir(), "zami-test-on-ci-"));
  try {
    const index = { GIT_INDEX_FILE: join(dir, "index") };
    copyFileSync(
      resolve(root, gitText(root, ["rev-parse", "--git-path", "index"])),
      index.GIT_INDEX_FILE,
    );
    git(root, ["add", "--update", "--", "."], index);
    const tree = gitText(root, ["write-tree"], index);
    // Not the developer's name and address: the commit is public.
    const identity = { NAME: "test-on-ci", EMAIL: "test-on-ci@zami.invalid" };
    const commit = gitText(
      root,
      ["-c", "commit.gpgSign=false", "commit-tree", tree, "-p", base, "-m", "Test on CI"],
      {
        GIT_AUTHOR_NAME: identity.NAME,
        GIT_AUTHOR_EMAIL: identity.EMAIL,
        GIT_COMMITTER_NAME: identity.NAME,
        GIT_COMMITTER_EMAIL: identity.EMAIL,
      },
    );
    const diff = gitList(root, ["diff", "--no-renames", "--name-status", "-z", base, commit]);
    const changed: Snapshot["changed"] = [];
    for (let i = 0; i < diff.length; i += 2) changed.push({ status: diff[i]!, path: diff[i + 1]! });
    // `1 XY S<commit><modified><untracked> … path`: a submodule's own state.
    const dirtySubmodules = gitList(root, [
      "status",
      "--porcelain=v2",
      "--no-renames",
      "--untracked-files=no",
      "--ignore-submodules=none",
      "-z",
    ])
      .filter((line) => /^1 \S+ S.(?:M.|.U) /.test(line))
      .map((line) => line.split(" ").slice(8).join(" "));
    return {
      commit,
      tree,
      base,
      files: gitList(root, ["ls-tree", "-r", "--name-only", "-z", commit]),
      changed,
      untracked: gitList(root, ["ls-files", "--others", "--exclude-standard", "-z"]),
      dirtySubmodules,
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const SECRET_FILE =
  /(?:^|\/)(?:\.env(?!\.(?:example|sample|template)$)[^/]*|\.dev\.vars[^/]*|\.npmrc|\.netrc|id_(?:rsa|dsa|ecdsa|ed25519)|credentials\.json|[^/]+\.(?:p8|p12|pfx|pem|key|jks|keystore|mobileprovision))$/i;

const SECRETS: [kind: string, pattern: RegExp][] = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ["a GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,})/],
  ["an API key", /\b(?:sk|rk|pk)[-_](?:ant|proj|live|test)[-_][\w-]{16,}|\bsk-[A-Za-z0-9]{32,}/],
  ["an AWS key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["a Google key", /\bAIza[\w-]{35}|\bya29\.[\w-]{20,}/],
  ["a Slack token", /\bxox[a-z]-[\w-]{10,}/],
  ["an npm token", /\bnpm_[A-Za-z0-9]{36}/],
  ["a GitLab token", /\bglpat-[\w-]{20,}/],
  ["a Matrix access token", /\b(?:syt|syr|mat|mct|mcr)_[A-Za-z0-9]{4,}_[\w-]{6,}/],
  ["a signed token (JWT)", /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ["a password in a URL", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@"'`]*:[^\s/@"'`${}]{3,}@/i],
];

// `apiKey: "…"`, `PASSWORD=…`: anything named like a secret with a literal value.
const ASSIGNED =
  /(?:secret|token|passw(?:or)?d|api_?-?key|private_?-?key|credentials?|bearer)\w*["']?\s*[:=]\s*(?:(["'`])([^"'`\s]{12,})\1|([^\s"'`(){}[\]<>;,$.]{16,})\s*$)/i;
const MADE_UP = /example|fake|dummy|placeholder|redacted|changeme|\$\{|xxxx|^test|^workspace:/i;

/** What in a line looks like a secret, if anything. */
export function secretIn(line: string): string | undefined {
  // UTF-16 text has a NUL in every ASCII character.
  const text = line.replaceAll("\0", "");
  for (const [kind, pattern] of SECRETS) if (pattern.test(text)) return kind;
  const assigned = ASSIGNED.exec(text);
  const value = assigned?.[2] ?? assigned?.[3];
  return value !== undefined && /\d/.test(value) && !MADE_UP.test(value)
    ? "a value named like a secret"
    : undefined;
}

/** Every place in what a snapshot publishes that looks like a secret, without its value. */
export function findSecrets(root: string, snapshot: Snapshot): string[] {
  const found = snapshot.changed
    .filter(({ status, path }) => status !== "D" && SECRET_FILE.test(path))
    .map(({ path }) => `${path}: the kind of file that holds secrets`);
  // Binary files too, as text.
  const diff = git(root, [
    "diff",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--text",
    "--unified=0",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    snapshot.base,
    snapshot.commit,
  ]).toString("latin1");
  let path = "";
  let line = 0;
  let removed = 0;
  let added = 0;
  // Counted by each hunk's header, so an added line that looks like a header isn't one.
  for (const text of diff.split("\n")) {
    if (removed > 0 && text.startsWith("-")) removed--;
    else if (added > 0 && text.startsWith("+")) {
      const kind = secretIn(text.slice(1));
      if (kind !== undefined) found.push(`${path}:${line}: ${kind}`);
      line++;
      added--;
    } else {
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
      if (hunk) {
        removed = Number(hunk[1] ?? 1);
        line = Number(hunk[2]);
        added = Number(hunk[3] ?? 1);
      } else if (text.startsWith("+++ b/")) path = text.slice("+++ b/".length).trimEnd();
    }
  }
  return found;
}

/** GitHub's standard runners, which cost nothing for a public repository; `-large` ones do. */
const LINUX_RUNNERS = ["ubuntu-latest", "ubuntu-24.04-arm"];
const MAC_RUNNER = "xcode-27";

/** Why a workflow as the snapshot has it must not be started, if there is a reason. */
export function workflowProblem(yaml: string, job: Job, isPublic: boolean): string | undefined {
  const runners = [...yaml.matchAll(/^\s*(?:- )?runs-on:\s*(.*?)\s*(?:#.*)?$/gm)].map(
    (match) => match[1]!,
  );
  if (!isPublic && runners.includes(MAC_RUNNER)) {
    return "the repository isn't public, so its macOS runner would cost money";
  }
  const other = runners.find((runner) => ![...LINUX_RUNNERS, MAC_RUNNER].includes(runner));
  if (runners.length === 0 || other !== undefined) {
    return `it must run only on GitHub's free standard runners, not ${other ?? "nothing"}`;
  }
  if (/\buses:.*\.github\/workflows\//.test(yaml)) return "it must not call another workflow";
  if (/\bsecrets\b\s*[.[:]/.test(yaml)) return "it must not use the repository's secrets";
  const missing = Object.keys(job.inputs).find(
    (input) => !new RegExp(`^ {6}${input}:`, "m").test(yaml),
  );
  if (missing !== undefined) {
    return `it has no "${missing}" input yet: bring this branch up to date with trunk`;
  }
  return undefined;
}

/** Names one run: when it was previewed, and a digest of the code and tests in it. */
export function approvalCode(snapshot: Snapshot, jobs: Job[], seconds: number): string {
  const what = jobs.map(({ workflow, inputs }) => [workflow, inputs]);
  const digest = createHash("sha256")
    .update(JSON.stringify([seconds, snapshot.base, snapshot.tree, what]))
    .digest("hex");
  return `${seconds.toString(36)}-${digest.slice(0, 12)}`;
}

/** Why a code doesn't approve this run, if it doesn't. */
export function approvalProblem(
  code: string,
  snapshot: Snapshot,
  jobs: Job[],
  now = Date.now(),
): string | undefined {
  const seconds = Number.parseInt(code.split("-")[0]!, 36);
  if (Number.isNaN(seconds) || approvalCode(snapshot, jobs, seconds) !== code) {
    return "That code is for other code or other tests than these, so Leon hasn't approved this run.";
  }
  const hours = (now / 1000 - seconds) / 3600;
  return hours < 0 || hours > APPROVAL_HOURS
    ? `That approval is more than ${APPROVAL_HOURS} hours old.`
    : undefined;
}

function describe(snapshot: Snapshot, jobs: Job[]): string {
  const list = (paths: string[]): string => paths.map((path) => `  ${path}`).join("\n");
  const { changed, untracked, dirtySubmodules } = snapshot;
  const ios = jobs.some((job) => job.inputs.platform === "ios");
  const parts = [
    `Tests:\n${list(jobs.map((job) => `${job.what}, ${job.estimate} (${job.workflow})`))}`,
    `Runners: GitHub's standard Linux runners${ios ? `, and its standard macOS runner (${MAC_RUNNER}) if the app must be built` : ""}, free for a public repository`,
    `Sent to: a temporary branch of github.com/${REPO}, which is PUBLIC. Anyone can see the code and the logs${ios ? " and download the built app" : ""}, also after the branch is deleted.`,
    changed.length === 0
      ? `Code: trunk at ${snapshot.base.slice(0, 10)}, with no changes`
      : `Code: trunk at ${snapshot.base.slice(0, 10)} with ${changed.length} changed files:\n${list(changed.map(({ status, path }) => `${status} ${path}`))}`,
  ];
  if (untracked.length > 0) {
    parts.push(
      `NOT sent, because git doesn't track them (git add them first):\n${list(untracked)}`,
    );
  }
  if (dirtySubmodules.length > 0) {
    parts.push(`NOT sent, edits inside submodules:\n${list(dirtySubmodules)}`);
  }
  return parts.join("\n");
}

function howToAsk(code: string): string {
  return `Leon must approve every run. Ask with the AskUserQuestion tool; plain text doesn't alert Leon.
Say in the question:
  - which tests, the runners and the minutes, as above (a build's and the flows' separately)
  - why the Mac can't run them now
  - that the code, the logs and any built app are PUBLIC, with the changed files listed
Only Leon's own yes to that question counts, for this one run: not another agent's, not an
earlier one, and not a permission prompt that an agent answered. After the yes, run the same
command with
  --leon-approved ${code}
The code stops working when the code or the tests change, after one run, and after ${APPROVAL_HOURS} hours.`;
}

/** A job's log as plain text, without GitHub's timestamps. */
export function plainLog(log: string): string {
  return stripVTControlCharacters(log).replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, "");
}

/** The number of tests or flows a passing log proves ran; 0 when it proves none. */
export function passedCount(log: string, workflow: Job["workflow"]): number {
  const summary =
    workflow === "zami-ci.yml"
      ? /^\s*Tests\s+(?:\d+ \w+ \| )*?(\d+) passed/m
      : /^Maestro on (?:android|ios) \([^)]*\): (\d+) passed, 0 failed/m;
  return Number(summary.exec(log)?.[1] ?? 0);
}

/** The end of the step that failed: from Vitest's list of failures, or its last lines. */
export function failureExcerpt(log: string, maxLines = 200): string {
  const lines = log.split(/\r?\n/);
  let end = lines.findLastIndex((line) => /^##\[error\].*exit code \d+/.test(line));
  if (end === -1) end = lines.findLastIndex((line) => line.startsWith("##[error]"));
  if (end === -1) end = lines.length - 1;
  const start = lines.findLastIndex((line, i) => i < end && line.startsWith("##[group]Run "));
  const step = lines.slice(Math.max(start, 0), end + 1);
  const failures = step.findIndex((line) => /Failed (?:Tests|Suites) \d+/.test(line));
  if (failures === -1) return step.slice(-maxLines).join("\n");
  const shown = step.slice(failures, failures + maxLines);
  const rest = step.length - failures - shown.length;
  return [...shown, ...(rest > 0 ? [`… ${rest} more lines in the log`] : [])].join("\n");
}

const execFileAsync = promisify(execFile);

async function gh(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("gh", args, { maxBuffer: 1024 ** 3 });
  return stdout;
}

async function ghApi<T>(path: string): Promise<T> {
  return JSON.parse(await gh(["api", `repos/${REPO}${path && `/${path}`}`])) as T;
}

/** Tries again after a failure, for GitHub's slow moments. */
async function retrying<T>(action: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await action();
    } catch (error) {
      if (attempt === attempts) throw error;
      await sleep(3000);
    }
  }
}

interface Run {
  id: number;
  html_url: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
}

/** The runs already found, as one command can start the same workflow twice. */
const claimed = new Set<number>();

/** Starts one workflow on the branch, waits for it and prints its result. True if it passed. */
async function runJob(
  job: Job,
  branch: string,
  commit: string,
  minutes: number,
  stop: AbortSignal,
): Promise<boolean> {
  const deadline = Date.now() + minutes * 60_000;
  const label = [job.workflow, job.inputs.platform].filter(Boolean).join(" ");
  const say = (message: string): void => console.log(`[${label}] ${message}`);
  const fields = Object.entries(job.inputs).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
  let run: Run | undefined;
  try {
    // Not retried: a request that GitHub took but didn't answer would start a second run.
    const started = await gh([
      "workflow",
      "run",
      job.workflow,
      "-R",
      REPO,
      "--ref",
      branch,
      ...fields,
    ]);
    const startedId = /\/actions\/runs\/(\d+)/.exec(started)?.[1];
    if (startedId !== undefined)
      run = await retrying(() => ghApi<Run>(`actions/runs/${startedId}`));
    // A gh that doesn't name the run it started: look for it.
    const query = `actions/workflows/${job.workflow}/runs?event=workflow_dispatch&branch=${encodeURIComponent(branch)}`;
    const appearBy = Math.min(deadline, Date.now() + 180_000);
    while (run === undefined) {
      stop.throwIfAborted();
      if (Date.now() > appearBy) throw new Error("GitHub took the request but started no run");
      await sleep(4000, undefined, { signal: stop });
      const { workflow_runs } = await retrying(() => ghApi<{ workflow_runs: Run[] }>(query));
      run = workflow_runs.find(
        (candidate) => candidate.head_sha === commit && !claimed.has(candidate.id),
      );
      if (run !== undefined) claimed.add(run.id);
    }
    say(run.html_url);
    const { id } = run;
    while (run.status !== "completed") {
      if (Date.now() > deadline) throw new Error(`not finished after ${minutes} minutes`);
      await sleep(10_000, undefined, { signal: stop });
      const next: Run = await retrying(() => ghApi<Run>(`actions/runs/${id}`));
      if (next.status !== run.status) say(next.status);
      run = next;
    }
    const { jobs } = await retrying(() =>
      ghApi<{ jobs: { id: number; name: string; conclusion: string }[] }>(
        `actions/runs/${id}/jobs`,
      ),
    );
    let passed = 0;
    for (const { id: jobId, name, conclusion } of jobs) {
      if (conclusion === "skipped") continue;
      const log = plainLog(
        await retrying(() =>
          gh(["api", "--allow-escape-sequences", `repos/${REPO}/actions/jobs/${jobId}/logs`]),
        ),
      );
      if (conclusion === "success") passed += passedCount(log, job.workflow);
      else console.log(`\n--- ${name}: ${conclusion} ---\n${failureExcerpt(log)}\n---`);
    }
    if (run.conclusion !== "success") {
      say(`FAILED (${run.conclusion}): ${job.what}\n${run.html_url}`);
      return false;
    }
    if (passed === 0) {
      say(`FAILED: the run ended well, but its log shows no test that ran\n${run.html_url}`);
      return false;
    }
    say(
      `PASSED, ${passed} ${job.workflow === "zami-ci.yml" ? "tests" : "flows"}: ${job.what}\n${run.html_url}`,
    );
    return true;
  } catch (error) {
    const reason = stop.aborted ? "stopped" : (error as Error).message;
    if (run?.status !== "completed" && run !== undefined) {
      await gh(["run", "cancel", String(run.id), "-R", REPO]).catch(() => {});
    }
    say(`NOT PASSED: ${reason}${run === undefined ? "" : `\n${run.html_url}`}`);
    return false;
  }
}

/** Runs the command; returns its exit code. */
export async function runTestOnCi(args: string[]): Promise<number> {
  try {
    if (args.includes("--help") || args.includes("-h")) {
      console.log(USAGE);
      return 0;
    }
    return await run(parseCommand(args));
  } catch (error) {
    console.error(`error: ${(error as Error).message}`);
    return error instanceof Refusal ? 2 : 1;
  }
}

async function run(command: Command): Promise<number> {
  const root = gitText(process.cwd(), ["rev-parse", "--show-toplevel"]);
  const origin = gitText(root, ["remote", "get-url", "--push", "origin"]);
  if (
    !/^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/git@|git@)github\.com[/:]leonsilicon\/zami(?:\.git)?\/?$/i.test(
      origin,
    )
  ) {
    throw new Refusal(`origin must push to github.com/${REPO}.`);
  }
  const snapshot = takeSnapshot(root);
  const jobs = jobsFor(command, snapshot.files);
  const isPublic = (await ghApi<{ visibility: string }>("")).visibility === "public";
  for (const job of jobs) {
    const path = `.github/workflows/${job.workflow}`;
    const problem = workflowProblem(
      gitText(root, ["show", `${snapshot.commit}:${path}`]),
      job,
      isPublic,
    );
    if (problem !== undefined) throw new Refusal(`Can't start ${path}: ${problem}.`);
  }
  console.log(describe(snapshot, jobs));
  const secrets = findSecrets(root, snapshot);
  // The workflow's inputs are public too.
  if (command.namePattern !== undefined && secretIn(command.namePattern) !== undefined) {
    secrets.push("--name");
  }
  if (secrets.length > 0) {
    throw new Refusal(
      `Nothing was sent. This looks like it holds secrets, and the repository is public:\n${secrets.map((place) => `  ${place}`).join("\n")}\n` +
        "Take them out. If a value is made up for a test, make that plain in it (example, fake, dummy).",
    );
  }

  if (command.dryRun || command.approval === undefined) {
    const code = approvalCode(snapshot, jobs, Math.floor(Date.now() / 1000));
    console.log(`\n${howToAsk(code)}`);
    if (command.dryRun) return 0;
    throw new Refusal("Nothing was sent or started: --leon-approved is missing.");
  }
  const problem = approvalProblem(command.approval, snapshot, jobs);
  if (problem !== undefined) {
    throw new Refusal(`${problem} Nothing was sent. Run it with --dry-run and ask Leon again.`);
  }
  const branch = `${BRANCH_PREFIX}${command.approval}`;
  const earlier = await ghApi<{ total_count: number }>(
    `actions/runs?branch=${encodeURIComponent(branch)}`,
  );
  if (earlier.total_count > 0) {
    throw new Refusal("That approval was already used. One yes covers one run: ask Leon again.");
  }

  const stop = new AbortController();
  const onSignal = (): void => stop.abort();
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  const ref = `refs/heads/${branch}`;
  // The empty lease makes the push fail if the branch exists: someone is using this approval.
  git(root, [
    "push",
    "--quiet",
    "--no-recurse-submodules",
    `--force-with-lease=${ref}:`,
    "origin",
    `${snapshot.commit}:${ref}`,
  ]);
  console.log(`\nPushed ${branch}`);
  try {
    const results = await Promise.all(
      jobs.map((job) =>
        runJob(
          job,
          branch,
          snapshot.commit,
          command.timeoutMinutes ?? job.timeoutMinutes,
          stop.signal,
        ),
      ),
    );
    return results.every(Boolean) ? 0 : 1;
  } finally {
    // The run's own caches, which nothing else can read, would push out trunk's.
    await gh([
      "cache",
      "delete",
      "--all",
      "--ref",
      ref,
      "--succeed-on-no-caches",
      "-R",
      REPO,
    ]).catch(() => {});
    try {
      git(root, ["push", "--quiet", "--no-recurse-submodules", "origin", `:${ref}`]);
      console.log(`Deleted ${branch}`);
    } catch {
      console.error(`warning: delete the branch yourself: git push origin :${ref}`);
    }
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}
