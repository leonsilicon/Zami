// `vpx _maestro ios --frostline <app>`: the iPhone flows on Linux, in Frostline
// (https://github.com/crowd-volt/frostline), which runs Apple's simulator system there. It
// can't compile, so it's given a Release simulator build, which carries its own JavaScript:
// there's no Metro. It reads a part of Maestro's flow format.
import { spawn } from "node:child_process";
import {
  cpSync,
  createWriteStream,
  globSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { appDir, repoRoot } from "@-/com.leonsilicon.zami.paths";
import { resolveFlows } from "#flows";
import { makeRunDir, summarize, writeReport, type FlowResult } from "#report";

/** How long a device may stay up: one flow, with room. */
const MINUTES = "20";

/**
 * A flow as Frostline can read it. It checks a whole file before it starts and refuses what it
 * doesn't know, so this leaves out:
 * - the Android-only steps, which never run on an iPhone but use selectors such as `checked`;
 * - `retryTapIfNoChange: false`. Frostline then may tap a second time, but only if neither the
 *   elements nor (once the screen is at rest) the picture changed after the first tap.
 */
export function flowForFrostline(flow: string): string {
  return flow
    .split(/^(?=- )/m)
    .filter(
      (step) =>
        !/^- runFlow:\n(?: {4,}.*\n)*? {4}when:\n(?: {6}.*\n)*? {6}platform: Android$/m.test(step),
    )
    .join("")
    .replaceAll(/^ +retryTapIfNoChange: false\n|, retryTapIfNoChange: false/gm, "");
}

/** Runs a command, copying what it prints to `log`; resolves to its exit code. */
function run(args: string[], log?: string): Promise<number> {
  return new Promise((done, reject) => {
    const file = log === undefined ? undefined : createWriteStream(log, { flags: "a" });
    const child = spawn("frostline", args, { stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk: Buffer) => {
        process.stdout.write(chunk);
        file?.write(chunk);
      });
    }
    child.on("error", reject);
    child.on("close", (code) => {
      file?.end();
      done(code ?? 1);
    });
  });
}

/** Runs the flows on `app`, each on a freshly started device with no app data. */
export async function runOnFrostline(app: string, names: string[], cwd: string): Promise<number> {
  const suiteDir = join(appDir(cwd), ".maestro");
  const flows = resolveFlows(suiteDir, names, cwd);
  const runDir = makeRunDir(repoRoot(cwd), "ios-frostline");
  const suite = join(runDir, "flows");
  cpSync(suiteDir, suite, { recursive: true });
  for (const file of globSync("**/*.yaml", { cwd: suite })) {
    const path = join(suite, file);
    writeFileSync(path, flowForFrostline(readFileSync(path, "utf8")));
  }

  const name = basename(app, ".app");
  if ((await run(["app", "add", resolve(cwd, app), "--no-warm"])) !== 0) {
    throw new Error(`Frostline couldn't add ${app}`);
  }
  const results: FlowResult[] = [];
  for (const flow of flows) {
    console.log(`\n▶ ${flow.name}`);
    const output = join(runDir, flow.name);
    mkdirSync(output, { recursive: true });
    const log = join(output, "output.log");
    const started = Date.now();
    const file = join(suite, relative(suiteDir, flow.path));
    try {
      let code = await run(["up", name, "--clear-state", "--minutes", MINUTES], log);
      if (code === 0) {
        // The build ignores METRO_HOST, but Frostline fails on a value that isn't set.
        code = await run(
          ["test", "flow", file, "-e", "METRO_HOST=none", "--output", join(output, "frostline")],
          log,
        );
      }
      if (code !== 0) {
        await run(["look", "--out", join(output, "last-screen.png")], join(output, "screen.txt"));
        await run(["logs", "--native", "--all", "--tail", "300"], join(output, "phone.log"));
      }
      results.push({
        name: flow.name,
        path: flow.path,
        status: code === 0 ? "passed" : "failed",
        attempts: 1,
        seconds: Math.round((Date.now() - started) / 1000),
        output,
      });
    } finally {
      await run(["down", "--all", "--wait"]);
    }
    writeReport(runDir, { platform: "ios", device: "frostline" }, results);
  }
  return summarize("ios", "frostline", results, runDir, cwd);
}
