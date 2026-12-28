// What a run leaves behind: its directory, `report.json` and the summary it prints.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

export interface FlowResult {
  name: string;
  path: string;
  status: "passed" | "failed";
  /** 2 when Maestro's driver failed to start the first time. */
  attempts: number;
  seconds: number;
  output: string;
}

export function makeRunDir(root: string, name: string): string {
  const time = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const runDir = join(root, "node_modules/.cache/zami/maestro", `${name}-${time}`);
  mkdirSync(runDir, { recursive: true });
  return runDir;
}

/** Writes what has run so far. `run` says where: the platform, device and so on. */
export function writeReport(
  runDir: string,
  run: Record<string, unknown>,
  flows: FlowResult[],
): void {
  writeFileSync(join(runDir, "report.json"), `${JSON.stringify({ ...run, flows }, null, 2)}\n`);
}

/**
 * Prints the results; returns the process exit code (0 when every flow passed).
 * `vpx _test-on-ci` reads the first line as proof that flows ran.
 */
export function summarize(
  platform: string,
  device: string,
  results: FlowResult[],
  runDir: string,
  cwd: string,
): number {
  const failed = results.filter((result) => result.status === "failed");
  console.log(
    `\nMaestro on ${platform} (${device}): ${results.length - failed.length} passed, ${failed.length} failed`,
  );
  for (const result of results) {
    const mark = result.status === "passed" ? "✓" : "✗";
    const output = result.status === "failed" ? `  ${relative(cwd, result.output)}` : "";
    const retried = result.attempts > 1 ? ", retried" : "";
    console.log(`  ${mark} ${result.name} (${result.seconds}s${retried})${output}`);
  }
  console.log(`Report: ${relative(cwd, join(runDir, "report.json"))}`);
  return failed.length === 0 ? 0 : 1;
}
