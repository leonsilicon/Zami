// The way to the Zami app's shell from the page: the shell's bootstrap defines it
// (bootstrap.ts in @-/com.leonsilicon.zami.shell) before any of this code runs. There's
// none where Zam's web app runs outside the app.

/** One of the shell's messages (protocol.ts in @-/com.leonsilicon.zami.shell). */
export interface ShellMessage {
  type: "zami";
  event: string;
  [field: string]: unknown;
}

interface ShellChannel {
  post?(message: ShellMessage): void;
}

function channel(): ShellChannel | undefined {
  return (globalThis as { __zamiShell?: ShellChannel }).__zamiShell;
}

/** Whether the page is in the Zami app. */
export function inShell(): boolean {
  return channel()?.post !== undefined;
}

export function postToShell(message: ShellMessage): void {
  channel()?.post?.(message);
}
