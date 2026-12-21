// One build at a time in the shared cache: two (Xcode's and `vpx _maestro`'s, or two
// checkouts') would write over each other's tree halfway through.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const RETRY_MS = 250;
/** A lock nobody has signed is one whose owner died as it took it, once it's this old. */
const UNSIGNED_MS = 5000;

/** Whether the process that holds the lock at `path` is there to give it back. */
function isHeld(path: string): boolean {
  let pid: number;
  try {
    pid = Number(readFileSync(join(path, "pid"), "utf8"));
  } catch {
    try {
      return Date.now() - statSync(path).mtimeMs < UNSIGNED_MS;
    } catch {
      return false;
    }
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // (There, but another user's.)
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Runs `work` while no other process holds the lock at `path`; `onWait` if one does now. */
export async function withLock<Result>(
  path: string,
  work: () => Promise<Result>,
  onWait: () => void = () => {},
): Promise<Result> {
  mkdirSync(dirname(path), { recursive: true });
  let waiting = false;
  for (;;) {
    try {
      mkdirSync(path);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    if (!isHeld(path)) {
      rmSync(path, { recursive: true, force: true });
      continue;
    }
    if (!waiting) onWait();
    waiting = true;
    await sleep(RETRY_MS);
  }
  try {
    writeFileSync(join(path, "pid"), String(process.pid));
    return await work();
  } finally {
    rmSync(path, { recursive: true, force: true });
  }
}
