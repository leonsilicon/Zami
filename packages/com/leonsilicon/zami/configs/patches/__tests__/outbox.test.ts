// The patched outbox (zam.send-before-sync), with stand-ins for what it imports from Zam.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
// oxlint-disable-next-line flatcap/no-unresolved-imports
import { readZamFile } from "@-/com.github.az4521.zam";
import { repoRoot } from "@-/com.leonsilicon.zami.paths";
import { beforeAll, test } from "vite-plus/test";
import { discoverCodemods, runCodemod } from "#codemods";

const ROOM = "!shared:example.org";

interface Outbox {
  initOutbox(): () => void;
  queueMessage(roomId: string, content: Record<string, unknown>): void;
  getOutboxItems(roomId: string): { content: Record<string, unknown> }[];
}

let script: string;

/** A module's code without its imports and exports, for a script that supplies the former. */
function body(typescript: string): string {
  return stripTypeScriptTypes(typescript)
    .replace(/^import [^;]*;$/gm, "")
    .replace(/^export /gm, "");
}

beforeAll(async () => {
  const codemod = discoverCodemods().find(({ name }) => name === "zam.send-before-sync")!;
  const dir = mkdtempSync(join(tmpdir(), "zami-outbox-"));
  try {
    const file = join(dir, "outbox.svelte.ts");
    writeFileSync(file, readZamFile(repoRoot(), "src/lib/stores/outbox.svelte.ts"));
    await runCodemod(codemod, file, "typescript");
    script = `${body(readZamFile(repoRoot(), "src/lib/utils/outbox.ts").toString())}
${body(readFileSync(file, "utf8"))}
({ initOutbox, queueMessage, getOutboxItems });`;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function page() {
  const storage = new Map<string, string>();
  const auth: { userId: string | null } = { userId: null };
  const sent: { by: string | null; body: unknown }[] = [];
  let ready = false;
  const outbox = runInNewContext(script, {
    $state: <T>(value: T) => value,
    auth,
    t: (key: string) => key,
    readScoped: (key: string, userId: string) => storage.get(`${key}:${userId}`) ?? null,
    writeScoped: (key: string, userId: string, value: string) =>
      storage.set(`${key}:${userId}`, value),
    removeScoped: (key: string, userId: string) => storage.delete(`${key}:${userId}`),
    classifySendError: () => "retriable",
    matrixErrorMessage: String,
    sendOutboxMessage: async (_roomId: string, content: { body: unknown }) => {
      sent.push({ by: auth.userId, body: content.body });
    },
    onSyncReconnected: () => () => {},
    onRoomsMayBeReady: () => () => {},
    isRoomReadyToSend: () => ready,
    window: { addEventListener() {}, removeEventListener() {} },
  }) as Outbox;
  return {
    outbox,
    sent,
    /** Signs `userId` in on this page, and mounts the app for it. */
    async signIn(userId: string, online: boolean) {
      auth.userId = userId;
      ready = online;
      const stop = outbox.initOutbox();
      await new Promise((resolve) => setTimeout(resolve, 0));
      return () => {
        stop();
        auth.userId = null;
      };
    },
  };
}

test("what an expired session left queued is sent by its own account alone", async () => {
  const { outbox, sent, signIn } = page();
  const expire = await signIn("@a:example.org", false);
  outbox.queueMessage(ROOM, { body: "from a" });
  expire();

  const signOut = await signIn("@b:example.org", true);
  assert.equal(outbox.getOutboxItems(ROOM).length, 0);
  assert.deepEqual(sent, []);
  signOut();

  await signIn("@a:example.org", true);
  assert.deepEqual(sent, [{ by: "@a:example.org", body: "from a" }]);
});
