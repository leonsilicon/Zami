import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

const program = ["program"];

export default function codemod(root: SgRoot): string | null {
  return editNodes(root, [
    {
      kinds: program,
      contains: 'from "$lib/utils/bootTiming";',
      from: 'import { bootMark, logBootTimeline } from "$lib/utils/bootTiming";\n',
      to:
        'import { bootMark, logBootTimeline } from "$lib/utils/bootTiming";\n' +
        "// Zami: what a launch has to do gives way to what the page is asked to do.\n" +
        'import { giveWay, pace, SLICE_MS, turn } from "@-/com.leonsilicon.zami.plugins/web";\n',
      marker:
        'import { giveWay, pace, SLICE_MS, turn } from "@-/com.leonsilicon.zami.plugins/web";',
    },
    {
      kinds: program,
      contains: "function kickSync(",
      from: `function kickSync(client: MatrixClient): void {`,
      to: `// ── The saved sync's replay and the crypto store ───────────────────────────
//
// A launch replays the sync saved on the device before it takes anything new
// from the server. For each encrypted room in it, the SDK waited for the
// crypto store to take the room's settings again, one room after the other
// (they are there since the room's encryption event first arrived), and
// queued every saved message for decryption on the way: thousands of calls
// into the store the replay, and then the first new sync, waited behind.
//
// So while the saved sync replays, neither is done. A room's settings are
// applied after it (the open room first, and at once for a room that's about
// to be sent to), and of its messages only what shows without opening the
// room is decrypted. The rest decrypt as they are shown (decryptForDisplay),
// as with sliding sync.

type ReplayCrypto = {
    onCryptoEvent(room: Room, event: MatrixEvent): Promise<void>;
    encryptEvent(event: MatrixEvent, room: Room): Promise<void>;
    prepareToEncrypt(room: Room): void;
    forceDiscardSession(roomId: string): Promise<void>;
};

/** The SDK's sync loop, as far as the replay reaches into it. */
type ReplaySync = {
    processSyncResponse(
        syncEventData: { fromCache?: boolean },
        data: ReplayData,
    ): Promise<void>;
};
type ReplayData = Record<string, unknown> & {
    rooms?: Record<string, unknown> & { join?: Record<string, unknown> };
};

/** True while the SDK replays the sync it saved: from reading it to the first sync state. */
let replayingSavedSync = false;
/**
 * True while the app asks for what it's about to show to be decrypted: that
 * doesn't wait for the replay's end. (The replay gives way between its
 * slices, so a room can be opened in the middle of it.)
 */
let replayWanted = false;
/** What applies the settings of each encrypted room the replay went through, once. */
let replayRoomSetups = new Map<string, () => Promise<void>>();
/** What was to be decrypted during the replay. */
let replayDecryptions: MatrixEvent[] = [];
/** The room the app opens on, whose messages and settings come first. */
let replayOpenRoomId: string | null = null;
/** Whether the saved sync is the store's own objects, to copy as they're replayed. */
let replayUncopied = false;
let replayGiveUp: ReturnType<typeof setTimeout> | null = null;
/** Called once the replay is over. */
let replayWaiters: (() => void)[] = [];
/** The subscribers to tell that the rooms changed, at the replay's next update. */
let replayUpdates: Set<() => void> | null = null;
/** True while the room the app opens on is announced: that doesn't wait. */
let replayUpdateNow = false;
const replayWatched = new WeakSet<object>();

/** How many of a room's newest encrypted messages are decrypted for its preview. */
const REPLAY_PREVIEW_EVENTS = 3;
/** The most rooms replayed, and the most messages decrypted, in one slice. */
const REPLAY_SLICE_MOST = 48;
const REPLAY_DECRYPT_MOST = 16;
/** How long the other rooms' messages wait for the first new sync. */
const REPLAY_LIVE_WAIT_MS = 2000;
/**
 * How long the replay waits, each time it gives way, for the page to stop
 * being used: the app is "Reconnecting…" until it's over, so not for long.
 * What nobody waits for (the other rooms' messages) waits longer.
 */
const REPLAY_PATIENCE_MS = 100;
/** How long a slice of the replay may hold the thread: most of a frame. */
const REPLAY_SLICE_MS = 12;
/** A sync from the server with more rooms than this is taken in slices too. */
const REPLAY_LIVE_ROOMS = 6;
/** What a sync says of this device's keys on the server. */
const REPLAY_KEY_COUNTS = [
    "device_one_time_keys_count",
    "device_unused_fallback_key_types",
    "org.matrix.msc2732.device_unused_fallback_key_types",
];
/** How often the app is told of the rooms a replay has brought in. */
const REPLAY_UPDATES_MS = 300;
const REPLAY_BACKGROUND_PATIENCE_MS = 1000;
/**
 * How long after its last slice a replay is taken to be over, whatever the
 * SDK said: nothing may stay undecrypted because a sync state never came.
 */
const REPLAY_GIVE_UP_MS = 10_000;

/** Before the client starts: follow its replay of the saved sync, if it has one. */
function watchSavedSyncReplay(
    client: MatrixClient,
    openRoomId?: string | null,
): void {
    replayingSavedSync = false;
    replayRoomSetups = new Map();
    replayDecryptions = [];
    replayOpenRoomId = openRoomId ?? null;
    replayUncopied = false;

    const store = client.store;
    if (!replayWatched.has(store)) {
        replayWatched.add(store);
        const getSavedSync = store.getSavedSync.bind(store);
        // The store's own backend (not a worker's) answers with a copy of
        // everything it has saved, made in one go. Uncopied, each room is
        // copied as its slice of the replay comes.
        const backend = (
            store as unknown as {
                backend?: {
                    syncAccumulator?: unknown;
                    getSavedSync?(copy: boolean): Promise<unknown>;
                };
            }
        ).backend;
        const uncopied =
            backend?.syncAccumulator &&
            typeof backend.getSavedSync === "function"
                ? backend
                : null;
        store.getSavedSync = (async () => {
            // (Uncopied only for a replay that's sliced here, which copies it.)
            const sliced =
                matrixClient === client && sliceSavedSyncReplay(client);
            const taken =
                sliced && uncopied
                    ? await uncopied.getSavedSync!(false).catch(() => undefined)
                    : undefined;
            const saved = taken === undefined ? await getSavedSync() : taken;
            // The SDK replays it as soon as this resolves.
            if (saved && sliced) {
                replayingSavedSync = true;
                replayUncopied = taken !== undefined;
                expectSavedSyncReplay(client);
            }
            return saved;
        }) as typeof store.getSavedSync;
    }
    const crypto = (client as unknown as { cryptoBackend?: ReplayCrypto })
        .cryptoBackend;
    // Without crypto nothing is decrypted or set up, replay or not.
    if (!crypto) return;
    if (!replayWatched.has(crypto)) {
        replayWatched.add(crypto);
        const onCryptoEvent = crypto.onCryptoEvent.bind(crypto);
        const encryptEvent = crypto.encryptEvent.bind(crypto);
        const prepareToEncrypt = crypto.prepareToEncrypt.bind(crypto);
        const forceDiscardSession = crypto.forceDiscardSession.bind(crypto);
        crypto.onCryptoEvent = (room, event) => {
            if (!replayingSavedSync || matrixClient !== client)
                return onCryptoEvent(room, event);
            let applied: Promise<void> | undefined;
            replayRoomSetups.set(
                room.roomId,
                () => (applied ??= onCryptoEvent(room, event)),
            );
            return Promise.resolve();
        };
        crypto.encryptEvent = async (event, room) => {
            await replayRoomSetups.get(event.getRoomId() ?? "")?.();
            return encryptEvent(event, room);
        };
        crypto.prepareToEncrypt = (room) => {
            const setup = replayRoomSetups.get(room.roomId);
            if (setup) void setup().then(() => prepareToEncrypt(room));
            else prepareToEncrypt(room);
        };
        crypto.forceDiscardSession = async (roomId) => {
            await replayRoomSetups.get(roomId)?.();
            return forceDiscardSession(roomId);
        };
    }
    if (!replayWatched.has(client)) {
        replayWatched.add(client);
        const decrypt = client.decryptEventIfNeeded.bind(client);
        client.decryptEventIfNeeded = (event, options) => {
            // State is read as it arrives: the replay waits for it.
            if (
                !replayingSavedSync ||
                replayWanted ||
                matrixClient !== client ||
                event.isState()
            )
                return decrypt(event, options);
            replayDecryptions.push(event);
            // Never a promise that waits for the replay to end: the replay
            // itself may be what's waiting.
            return Promise.resolve();
        };
    }
}

/**
 * Tells a subscriber that the rooms changed, a few times a second while the
 * saved sync replays: its rooms arrive a few every few milliseconds, and the
 * app rebuilds its lists (and every row of them looks at what changed) each
 * time it's told, which took as much of the page's thread as the replay did.
 */
function roomUpdateDuringReplay(update: () => void): void {
    if (!replayingSavedSync || replayUpdateNow) return update();
    if (!replayUpdates) {
        const updates = (replayUpdates = new Set<() => void>());
        setTimeout(() => {
            if (replayUpdates === updates) replayUpdates = null;
            for (const pending of updates) pending();
        }, REPLAY_UPDATES_MS);
    }
    replayUpdates.add(update);
}

/** Decrypts what the app is about to show, replay or not. */
function decryptWanted(client: MatrixClient, event: MatrixEvent): void {
    replayWanted = true;
    try {
        void client.decryptEventIfNeeded(event);
    } finally {
        replayWanted = false;
    }
}

/**
 * Whether the saved sync is being replayed: the rooms the app shows are still
 * turning from their saved stand-ins into the SDK's (Zami's launch frame
 * stays over the app until the room it shows has).
 */
export function isSavedSyncReplaying(): boolean {
    return replayingSavedSync;
}

/** Resolves once the saved sync isn't being replayed: at once, if it isn't. */
function savedSyncReplayed(): Promise<void> {
    if (!replayingSavedSync) return Promise.resolve();
    return new Promise((resolve) => replayWaiters.push(resolve));
}

/** The replay is over this long after its last slice, whatever the SDK said. */
function expectSavedSyncReplay(client: MatrixClient): void {
    if (replayGiveUp !== null) clearTimeout(replayGiveUp);
    const setups = replayRoomSetups;
    replayGiveUp = setTimeout(() => {
        replayGiveUp = null;
        if (replayRoomSetups === setups) finishSavedSyncReplay(client);
    }, REPLAY_GIVE_UP_MS);
}

/**
 * Has the SDK replay the saved sync a few rooms at a time. In one go it holds
 * the page's thread from the moment the app is drawn until every room is in
 * (0.4 s for 300 rooms on a desktop, several times that on a phone): the app
 * is on screen and takes no tap, no key and no frame. So the room the app
 * opens on is replayed first, with what isn't a room's, and the rest follows
 * in slices of a few milliseconds that give way to what the page is asked to
 * do between them, and wait while it's being used.
 */
function sliceSavedSyncReplay(client: MatrixClient): boolean {
    const api = (client as unknown as { syncApi?: ReplaySync }).syncApi;
    if (!api || typeof api.processSyncResponse !== "function") return false;
    if (replayWatched.has(api)) return true;
    replayWatched.add(api);
    const process = api.processSyncResponse.bind(api);
    // (What the store handed out uncopied is its own: the SDK changes what it replays.)
    const copy = <T,>(value: T): T =>
        replayUncopied && value !== undefined
            ? (JSON.parse(JSON.stringify(value)) as T)
            : value;
    /** Whether the client was stopped, or another has its place: the rest isn't wanted. */
    const over = (): boolean =>
        matrixClient !== client ||
        (client as unknown as { syncApi?: ReplaySync }).syncApi !== api;
    /** Runs the rooms through "each", as many at a time as a slice has time for, giving way between. */
    const inSlices = async (
        roomIds: string[],
        each: (roomIds: string[]) => Promise<void>,
    ): Promise<void> => {
        // (A slice in each frame the page draws: it keeps drawing, at its rate.)
        const pacing = pace(REPLAY_PATIENCE_MS, { eachFrame: true });
        let size = 1;
        for (let from = 0; from < roomIds.length; ) {
            await pacing.rest();
            if (over()) return;
            const started = performance.now();
            const slice = roomIds.slice(from, from + size);
            from += slice.length;
            await each(slice);
            // Going by the last one.
            const took = Math.max(performance.now() - started, 0.5);
            size = Math.max(
                1,
                Math.min(
                    REPLAY_SLICE_MOST,
                    Math.round((size * REPLAY_SLICE_MS) / took),
                ),
            );
        }
    };
    const pick = (
        join: Record<string, unknown>,
        roomIds: string[],
        of: <T,>(value: T) => T,
    ): Record<string, unknown> => {
        const rooms: Record<string, unknown> = {};
        for (const roomId of roomIds) rooms[roomId] = of(join[roomId]);
        return rooms;
    };
    // The room the app opens on comes first.
    const openFirst = (roomIds: string[]): string[] =>
        replayOpenRoomId !== null && roomIds.includes(replayOpenRoomId)
            ? [
                  replayOpenRoomId,
                  ...roomIds.filter((roomId) => roomId !== replayOpenRoomId),
              ]
            : roomIds;

    api.processSyncResponse = async (syncEventData, data) => {
        const join = data.rooms?.join;
        if (!syncEventData.fromCache) {
            // What the server has after a while away (or a first sync) brings
            // as many rooms as a saved sync does, and held the thread as
            // long: the same slices. What isn't a room's (keys sent to this
            // device first of all) goes with the first of them, at once.
            const roomIds = join ? openFirst(Object.keys(join)) : [];
            if (!join || roomIds.length <= REPLAY_LIVE_ROOMS || over())
                return process(syncEventData, data);
            const same = <T,>(value: T): T => value;
            const first = roomIds[0] === replayOpenRoomId ? [roomIds[0]] : [];
            await process(syncEventData, {
                ...data,
                rooms: { ...data.rooms, join: pick(join, first, same) },
            });
            // (The counts of this device's keys, as the server gave them:
            // left out, they'd be taken for none left.)
            const keys: ReplayData = { next_batch: data.next_batch };
            for (const field of REPLAY_KEY_COUNTS)
                if (field in data) keys[field] = data[field];
            let failed: unknown;
            await inSlices(roomIds.slice(first.length), (slice) =>
                process(syncEventData, {
                    ...keys,
                    rooms: { join: pick(join, slice, same) },
                }).catch((error: unknown) => {
                    // The rooms after it still get theirs.
                    failed ??= error;
                }),
            );
            if (failed !== undefined) throw failed;
            return;
        }
        if (!join || matrixClient !== client)
            return process(syncEventData, copy(data));
        const { join: _join, ...otherRooms } = data.rooms ?? {};
        const { rooms: _rooms, ...notRooms } = data;
        const roomIds = openFirst(Object.keys(join));
        const open = roomIds[0] === replayOpenRoomId ? [roomIds[0]] : [];
        await process(syncEventData, {
            ...copy(notRooms),
            rooms: { ...copy(otherRooms), join: pick(join, open, copy) },
        });
        finishOpenRoomReplay(client);
        await inSlices(roomIds.slice(open.length), async (slice) => {
            await process(syncEventData, {
                next_batch: data.next_batch,
                rooms: { join: pick(join, slice, copy) },
            });
            expectSavedSyncReplay(client);
        });
    };
    return true;
}

/** The room the app opens on is in: its messages and its settings don't wait for the rest. */
function finishOpenRoomReplay(client: MatrixClient): void {
    const openRoomId = replayOpenRoomId;
    if (!openRoomId || !client.getRoom(openRoomId)) return;
    const others: MatrixEvent[] = [];
    for (const event of replayDecryptions) {
        if (event.getRoomId() === openRoomId) decryptWanted(client, event);
        else others.push(event);
    }
    replayDecryptions = others;
    void replayRoomSetups.get(openRoomId)?.().catch(() => {});
    // The app shows the room's saved stand-in until it hears the SDK has it.
    replayUpdateNow = true;
    try {
        notifyRoomUpdate();
    } finally {
        replayUpdateNow = false;
    }
}

/** The replay is over: do what it left, the open room's at once. */
function finishSavedSyncReplay(client: MatrixClient): void {
    if (!replayingSavedSync) return;
    replayingSavedSync = false;
    if (replayGiveUp !== null) clearTimeout(replayGiveUp);
    replayGiveUp = null;
    const waiters = replayWaiters;
    replayWaiters = [];
    for (const over of waiters) over();
    const openRoomId = replayOpenRoomId;
    const asked = replayDecryptions;
    replayDecryptions = [];

    // What shows without opening a room: its unread messages (their text
    // decides its counts and highlights), its newest for the preview, and
    // each thread's newest. All of the open room's.
    const shown = new Set<MatrixEvent>();
    const userId = client.getUserId();
    for (const room of client.getRooms()) {
        const events = room.getLiveTimeline().getEvents();
        const readUpTo = userId ? room.getEventReadUpTo(userId, true) : null;
        const read = readUpTo
            ? events.findIndex((e) => e.getId() === readUpTo)
            : -1;
        // A receipt older than what's saved leaves all of it unread.
        const unreadFrom =
            room.roomId === openRoomId
                ? 0
                : read !== -1
                  ? read + 1
                  : readUpTo && room.getUnreadNotificationCount() > 0
                    ? 0
                    : events.length;
        let previews = REPLAY_PREVIEW_EVENTS;
        for (let i = events.length - 1; i >= 0; i--) {
            if (i < unreadFrom && previews <= 0) break;
            if (!events[i].isEncrypted()) continue;
            shown.add(events[i]);
            // A reaction or an edit isn't what a preview shows: look past it.
            const relation =
                events[i].getWireContent()?.["m.relates_to"]?.rel_type;
            if (relation !== "m.annotation" && relation !== "m.replace")
                previews--;
        }
        for (const thread of room.getThreads()) {
            const newest = thread.events[thread.events.length - 1];
            if (newest) shown.add(newest);
        }
    }

    const first: MatrixEvent[] = [];
    const rest: MatrixEvent[] = [];
    for (const event of asked) {
        const roomId = event.getRoomId();
        const replayed =
            !!roomId &&
            client.getRoom(roomId)?.findEventById(event.getId() ?? "") ===
                event;
        // What the app itself asked for (a saved room's message, say) is
        // none of the replay's: it was wanted, and has waited.
        if (!replayed || roomId === openRoomId) first.push(event);
        else if (shown.has(event)) rest.push(event);
    }
    for (const event of first) void client.decryptEventIfNeeded(event);
    const setups = replayRoomSetups;
    void setups.get(openRoomId ?? "")?.().catch(() => {});

    // The other rooms' follow what the server has since, the newest first,
    // and in the background: a few in each frame the page draws, and none
    // while it's being used. At once, they'd hold up that sync in the crypto
    // store, and back to back they hold the app on the main thread for as
    // long as there are any (seconds, for an account with much unread).
    rest.sort((a, b) => b.getTs() - a.getTs());
    const others = async (): Promise<void> => {
        const stale = (): boolean =>
            matrixClient !== client || replayRoomSetups !== setups;
        const pacing = pace(REPLAY_BACKGROUND_PATIENCE_MS, { eachFrame: true });
        let size = 1;
        for (let i = 0; i < rest.length; ) {
            await pacing.rest();
            if (stale()) return;
            const started = performance.now();
            const events = rest.slice(i, i + size);
            i += events.length;
            await Promise.allSettled(
                events.map((event) => client.decryptEventIfNeeded(event)),
            );
            // As many as a slice has time for, going by the last ones.
            const took = Math.max(performance.now() - started, 0.5);
            size = Math.max(
                1,
                Math.min(REPLAY_DECRYPT_MOST, Math.round((size * SLICE_MS) / took)),
            );
        }
        for (const [roomId, setup] of setups) {
            await pacing.rest();
            if (stale()) return;
            if (roomId !== openRoomId) await setup().catch(() => {});
        }
    };
    let waiting: ReturnType<typeof setTimeout> | null = null;
    const start = (): void => {
        if (waiting === null) return;
        clearTimeout(waiting);
        waiting = null;
        client.off(ClientEvent.Sync, onLive as never);
        void others();
    };
    const onLive = (
        _state: string,
        _prev: string | null,
        data?: { fromCache?: boolean },
    ): void => {
        if (!data?.fromCache) start();
    };
    client.on(ClientEvent.Sync, onLive as never);
    // Offline, or the server is slow: they don't wait for it for long.
    waiting = setTimeout(start, REPLAY_LIVE_WAIT_MS);
}

function kickSync(client: MatrixClient): void {`,
      marker: "function watchSavedSyncReplay(",
    },
    {
      kinds: program,
      contains: "function onRoomUpdate(",
      from: `    if (!matrixClient) return () => {};
    roomUpdateSubscribers.add(callback);
    const syncHandler = (state: string) => {
        if (state === "PREPARED" || state === "SYNCING") callback();
    };
    matrixClient.on(ClientEvent.Sync, syncHandler as never);
    matrixClient.on("Room.myMembership" as never, callback as never);
    matrixClient.on(RoomEvent.Tags as never, callback as never);
    return () => {
        roomUpdateSubscribers.delete(callback);
        matrixClient?.off(ClientEvent.Sync, syncHandler as never);
        matrixClient?.off("Room.myMembership" as never, callback as never);
        matrixClient?.off(RoomEvent.Tags as never, callback as never);
    };`,
      to: `    if (!matrixClient) return () => {};
    // (Not for every few rooms the saved sync's replay brings in.)
    const update = (): void => roomUpdateDuringReplay(callback);
    roomUpdateSubscribers.add(update);
    const syncHandler = (state: string) => {
        if (state === "PREPARED" || state === "SYNCING") callback();
    };
    matrixClient.on(ClientEvent.Sync, syncHandler as never);
    matrixClient.on("Room.myMembership" as never, update as never);
    matrixClient.on(RoomEvent.Tags as never, update as never);
    return () => {
        roomUpdateSubscribers.delete(update);
        matrixClient?.off(ClientEvent.Sync, syncHandler as never);
        matrixClient?.off("Room.myMembership" as never, update as never);
        matrixClient?.off(RoomEvent.Tags as never, update as never);
    };`,
      marker: "const update = (): void => roomUpdateDuringReplay(callback);",
    },
    {
      kinds: program,
      contains: "function decryptForDisplay(",
      from: `        if (e.shouldAttemptDecryption())
            void matrixClient.decryptEventIfNeeded(e);`,
      to: `        // (Wanted now: a room opened while the saved sync replays shows its messages.)
        if (e.shouldAttemptDecryption()) decryptWanted(matrixClient, e);`,
      marker: "if (e.shouldAttemptDecryption()) decryptWanted(matrixClient, e);",
    },
    {
      kinds: program,
      contains: "function decryptForDisplay(",
      from: `        if (replacement?.shouldAttemptDecryption())
            void matrixClient.decryptEventIfNeeded(replacement);`,
      to: `        if (replacement?.shouldAttemptDecryption())
            decryptWanted(matrixClient, replacement);`,
      marker: "decryptWanted(matrixClient, replacement);",
    },
    {
      kinds: program,
      contains: "function startSync(",
      from: `    initialSyncComplete = false;
    resetLiveSyncDelivered();
    lastSyncState = null;
`,
      to: `    initialSyncComplete = false;
    resetLiveSyncDelivered();
    lastSyncState = null;
    watchSavedSyncReplay(client, preferredRoomId);
`,
      marker: "    watchSavedSyncReplay(client, preferredRoomId);",
    },
    {
      kinds: program,
      contains: "function startSync(",
      from: `            lastSyncState = state;
            if (isHealthySyncState(state)) {
`,
      to: `            finishSavedSyncReplay(client);
            lastSyncState = state;
            if (isHealthySyncState(state)) {
`,
      marker: "            finishSavedSyncReplay(client);",
    },
  ]);
}
