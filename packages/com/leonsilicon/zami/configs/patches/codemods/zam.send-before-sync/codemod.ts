import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

const program = ["program"];

const clientEdits = [
  {
    kinds: program,
    contains: "function isRoomCachedOnly(",
    from: `export function isRoomCachedOnly(roomId: string): boolean {
    return !!roomListCache?.rooms.get(roomId) && !matrixClient?.getRoom(roomId);
}
`,
    to: `export function isRoomCachedOnly(roomId: string): boolean {
    return !!roomListCache?.rooms.get(roomId) && !matrixClient?.getRoom(roomId);
}

/** The SDK can only encrypt a send once it has the room and its state. */
function holdSendsForCachedRooms(client: MatrixClient): void {
    const sendEvent = client.sendEvent.bind(client) as (
        roomId: string, ...args: unknown[]
    ) => Promise<unknown>;
    client.sendEvent = ((roomId: string, ...args: unknown[]) => {
        if (!roomListCache?.rooms.has(roomId) || isRoomReadyToSend(roomId))
            return sendEvent(roomId, ...args);

        return new Promise<void>((resolve, reject) => {
            const unsubscribe = onRoomsMayBeReady(() => {
                if (matrixClient !== client || !isRoomReadyToSend(roomId)) return;
                clearTimeout(timer);
                unsubscribe();
                resolve();
            });
            const timer = setTimeout(() => {
                unsubscribe();
                reject(new Error(t("messageInput.roomNotLoadedYet")));
            }, 60_000);
        }).then(() => {
            if (matrixClient !== client) throw new Error(t("client.notLoggedIn"));
            return sendEvent(roomId, ...args);
        });
    }) as typeof client.sendEvent;
}
`,
    marker: "function holdSendsForCachedRooms(",
  },
  {
    kinds: program,
    contains: "function createAuthenticatedClient(",
    from: `    letPolicyRefusalsPassSendGate();
    installClient(client);`,
    to: `    letPolicyRefusalsPassSendGate();
    holdSendsForCachedRooms(client);
    installClient(client);`,
    marker: "    holdSendsForCachedRooms(client);\n    installClient(client);",
  },
  {
    kinds: program,
    contains: "function sendOutboxMessage(",
    from: `/**
 * Send a fully-built message content object for the offline outbox
 * (stores/outbox). 2-arg sendMessage form ONLY (the 3-arg overload treats a
 * $-prefixed string as a thread id — CLAUDE.md landmine). On failure the SDK
 * has synthesized a NOT_SENT local echo; snapshot pending echoes before the
 * send so we cancel ONLY the echo our own send created — never a concurrent
 * file/thread/direct send's failed echo (which would make that other message
 * silently vanish).
 */
export async function sendOutboxMessage(
    roomId: string,
    content: Record<string, unknown>,
): Promise<string> {
    if (!matrixClient) throw new Error(t("client.notLoggedIn"));
    const room = matrixClient.getRoom(roomId);
    // Snapshot the echoes that already exist so that, on failure, we cancel
    // ONLY the NOT_SENT echo our own send just created — never a concurrent
    // file/thread/direct send's failed echo (which would make that other
    // message silently vanish).
    const before = new Set(
        (room?.getPendingEvents() ?? []).map((e) => e.getId()),
    );
    try {
        const res = await matrixClient.sendMessage(roomId, content as never);
        return res.event_id;
    } catch (err) {
        const pending = matrixClient.getRoom(roomId)?.getPendingEvents() ?? [];
        for (let i = pending.length - 1; i >= 0; i--) {
            const ev = pending[i];
            if (ev.status === EventStatus.NOT_SENT && !before.has(ev.getId())) {
                matrixClient.cancelPendingEvent(ev);
                break;
            }
        }
        throw err;
    }
}`,
    to: `/** Send an outbox item with the same transaction id on every retry. */
export async function sendOutboxMessage(
    roomId: string,
    content: Record<string, unknown>,
    txnId: string,
): Promise<string> {
    if (!matrixClient) throw new Error(t("client.notLoggedIn"));
    const client = matrixClient;
    try {
        const res = await client.sendMessage(roomId, content as never, txnId);
        return res.event_id;
    } catch (err) {
        const pending = client.getRoom(roomId)?.getPendingEvents() ?? [];
        const echo = pending.find(
            (event) => event.status === EventStatus.NOT_SENT && event.getTxnId() === txnId,
        );
        if (echo) client.cancelPendingEvent(echo);
        throw err;
    }
}`,
    marker: "with the same transaction id on every retry",
  },
];

const outboxEdits = [
  {
    kinds: program,
    contains: 'import { t } from "$lib/i18n";',
    from: 'import { t } from "$lib/i18n";',
    to: `import { t } from "$lib/i18n";
import { auth } from "$lib/stores/auth.svelte";
import { readScoped, removeScoped, writeScoped } from "$lib/utils/scopedStorage";`,
    marker: 'import { readScoped, removeScoped, writeScoped } from "$lib/utils/scopedStorage";',
  },
  {
    kinds: program,
    contains: "function flushRoom(",
    from: `/** Apply a reducer result and bump the reactivity tick. */
function commit(next: OutboxState): void {
    state.s = next;
    state.tick++;
}
`,
    to: `// Zami: the outbox outlives the page. A message queued in the first moments of
// a launch must not be lost when the app is left and its web process is killed
// before sync has delivered the room.
const PERSIST_KEY = "zami_outbox";

interface PersistedItem {
    id: string;
    roomId: string;
    content: Record<string, unknown>;
}

function persist(): void {
    const userId = auth.userId;
    if (!userId) return;
    // A failed item is kept as well: it's still the user's unsent message.
    const items: PersistedItem[] = state.s.items.map((item) => ({
        id: item.id,
        roomId: item.roomId,
        content: { ...item.content },
    }));
    if (items.length === 0) removeScoped(PERSIST_KEY, userId);
    else writeScoped(PERSIST_KEY, userId, JSON.stringify(items));
}

/** Queue again what an earlier page left unsent. */
function restoreOutbox(): void {
    const userId = auth.userId;
    if (!userId) return;
    let saved: unknown;
    try {
        saved = JSON.parse(readScoped(PERSIST_KEY, userId) ?? "[]");
    } catch {
        return;
    }
    if (!Array.isArray(saved)) return;
    let next = state.s;
    for (const item of saved as Partial<PersistedItem>[]) {
        if (
            typeof item?.id !== "string" ||
            typeof item.roomId !== "string" ||
            typeof item.content !== "object" ||
            item.content === null
        )
            continue;
        next = enqueue(next, {
            id: item.id,
            roomId: item.roomId,
            content: item.content,
            seq: ++counter,
        });
    }
    if (next !== state.s) commit(next);
}

/** Apply a reducer result and bump the reactivity tick. */
function commit(next: OutboxState): void {
    state.s = next;
    state.tick++;
    persist();
}
`,
    marker: "function restoreOutbox(",
  },
  {
    kinds: program,
    contains: "function queueMessage(",
    from: "    commit(enqueue(state.s, { id: `o${seq}`, roomId, content, seq }));",
    to: `    // Zami: unique across page loads, as it's also the transaction id.
    const id = \`zami\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 10)}\`;
    commit(enqueue(state.s, { id, roomId, content, seq }));`,
    marker: "    commit(enqueue(state.s, { id, roomId, content, seq }));",
  },
  {
    kinds: program,
    contains: "function flushRoom(",
    from: `                await sendOutboxMessage(roomId, {
                    ...item.content,
                });`,
    to: `                await sendOutboxMessage(
                    roomId,
                    { ...item.content },
                    item.id,
                );`,
    marker: "                    item.id,\n                );",
  },
  {
    kinds: program,
    contains: "Session-scoped in-memory",
    from: `// Session-scoped in-memory, like composerFileQueue — an account switch is a full
// page reload, so there is no cross-account keying or persistence.`,
    to: "// The queued messages are persisted per account and restored on mount.",
    marker: "// The queued messages are persisted per account",
  },
  {
    kinds: program,
    contains: "export function hasOutboxItems(",
    from: "/** Whether any room has a message waiting (memory only: lost on reload). */",
    to: "/** Whether any room has a message waiting. */",
    marker: "/** Whether any room has a message waiting. */",
  },
  {
    kinds: program,
    contains: "function initOutbox(",
    from: `    const unsubReconnect = onSyncReconnected(flushOutbox);`,
    to: `    restoreOutbox();
    const unsubReconnect = onSyncReconnected(flushOutbox);`,
    marker: "    restoreOutbox();",
  },
  {
    kinds: program,
    contains: "function initOutbox(",
    from: `        if (hasOutboxItems()) flushOutbox();
    });
    return () => {`,
    to: `        if (hasOutboxItems()) flushOutbox();
    });
    flushOutbox();
    return () => {`,
    marker: "    });\n    flushOutbox();\n    return () => {",
  },
];

/**
 * Makes `edits`, and checks that the file then has each one: an edit whose marker upstream
 * already had would otherwise be skipped as made, and the file left half-changed.
 */
function edit(root: SgRoot, edits: Parameters<typeof editNodes>[1]): string | null {
  const changed = editNodes(root, edits);
  const source = changed ?? root.root().text();
  for (const { to } of edits) {
    if (to !== "" && !source.includes(to)) {
      throw new Error(
        `${root.filename()}: an edit wasn't made: ${JSON.stringify(to.slice(0, 160))}`,
      );
    }
  }
  return changed;
}

export default function codemod(root: SgRoot): string | null {
  const filename = root.filename();
  if (filename.endsWith("/client.ts")) return edit(root, clientEdits);
  if (filename.endsWith("/outbox.svelte.ts")) return edit(root, outboxEdits);
  throw new Error(`zam.send-before-sync codemod: unexpected file ${filename}`);
}
