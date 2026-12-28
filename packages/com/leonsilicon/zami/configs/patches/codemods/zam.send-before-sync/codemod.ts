import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

const clientEdits = [
  {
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
  },
  {
    contains: "function createAuthenticatedClient(",
    from: `    letPolicyRefusalsPassSendGate();
    keepGameMovesInRoom();
    applyEditsInJumpViews();
    installClient(client);`,
    to: `    letPolicyRefusalsPassSendGate();
    keepGameMovesInRoom();
    applyEditsInJumpViews();
    holdSendsForCachedRooms(client);
    installClient(client);`,
  },
  {
    contains: "function sendOutboxMessage(",
    from: `    hideHistory = false,
): Promise<string> {
    if (!matrixClient) throw new Error(t("client.notLoggedIn"));
    const client = matrixClient;
    const room = client.getRoom(roomId);`,
    to: `    hideHistory = false,
    // Zami: an outbox item sends with the same transaction id on every retry.
    txnId?: string,
): Promise<string> {
    if (!matrixClient) throw new Error(t("client.notLoggedIn"));
    const client = matrixClient;
    const room = client.getRoom(roomId);`,
  },
  {
    contains: "function sendOutboxMessage(",
    from: `        return await sendMaybeHidden(client, roomId, content, {
            enabled: hideHistory,
            isCurrent: () => matrixClient === client,
        });`,
    to: `        return await sendMaybeHidden(client, roomId, content, {
            enabled: hideHistory,
            txnId,
            isCurrent: () => matrixClient === client,
        });`,
  },
  {
    contains: "function sendOutboxMessage(",
    from: `            if (ev.status === EventStatus.NOT_SENT && !before.has(ev.getId())) {
                forgetHiddenSend(ev);`,
    to: `            if (
                ev.status === EventStatus.NOT_SENT &&
                (txnId ? ev.getTxnId() === txnId : !before.has(ev.getId()))
            ) {
                forgetHiddenSend(ev);`,
  },
];

const outboxEdits = [
  {
    from: 'import { t } from "$lib/i18n";',
    to: `import { t } from "$lib/i18n";
import { auth } from "$lib/stores/auth.svelte";
import { readScoped, removeScoped, writeScoped } from "$lib/utils/scopedStorage";`,
  },
  {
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

/** The account whose messages the outbox holds. */
let owner: string | null = null;

/**
 * Makes the outbox the signed-in account's. A session that expires gives way to the next
 * account without a page load, and what the last one left queued isn't the next one's to
 * send: it stays saved for its own account.
 */
function takeOutbox(): void {
    const userId = auth.userId;
    if (!userId || userId === owner) return;
    if (owner !== null) {
        state.s = emptyOutbox;
        flushing.clear();
    }
    owner = userId;
}

function persist(): void {
    if (owner === null) return;
    // A failed item is kept as well: it's still the user's unsent message.
    const items: PersistedItem[] = state.s.items.map((item) => ({
        id: item.id,
        roomId: item.roomId,
        content: { ...item.content },
    }));
    if (items.length === 0) removeScoped(PERSIST_KEY, owner);
    else writeScoped(PERSIST_KEY, owner, JSON.stringify(items));
}

/** Queue again what an earlier page left unsent. */
function restoreOutbox(): void {
    takeOutbox();
    if (owner === null) return;
    let saved: unknown;
    try {
        saved = JSON.parse(readScoped(PERSIST_KEY, owner) ?? "[]");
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
  },
  {
    contains: "function queueMessage(",
    from: "    commit(enqueue(state.s, { id: `o${seq}`, roomId, content, seq }));",
    to: `    // Zami: unique across page loads, as it's also the transaction id.
    takeOutbox();
    const id = \`zami\${Date.now().toString(36)}\${Math.random().toString(36).slice(2, 10)}\`;
    commit(enqueue(state.s, { id, roomId, content, seq }));`,
  },
  {
    contains: "function flushRoom(",
    from: `                await sendOutboxMessage(roomId, {
                    ...item.content,
                });`,
    to: `                await sendOutboxMessage(
                    roomId,
                    { ...item.content },
                    false,
                    item.id,
                );`,
  },
  {
    contains: "function initOutbox(",
    from: `    const unsubReconnect = onSyncReconnected(flushOutbox);`,
    to: `    restoreOutbox();
    const unsubReconnect = onSyncReconnected(flushOutbox);`,
  },
  {
    contains: "function initOutbox(",
    from: `        if (hasOutboxItems()) flushOutbox();
    });
    return () => {`,
    to: `        if (hasOutboxItems()) flushOutbox();
    });
    flushOutbox();
    return () => {`,
  },
];

export default function codemod(root: SgRoot): string | null {
  const filename = root.filename();
  if (filename.endsWith("/client.ts")) return editNodes(root, clientEdits);
  if (filename.endsWith("/outbox.svelte.ts")) return editNodes(root, outboxEdits);
  throw new Error(`zam.send-before-sync codemod: unexpected file ${filename}`);
}
