// What the app shows while it starts. The shell draws the launch frame first, before any of
// this code has loaded: the app as it last looked (launch-page.ts), with a composer that
// takes typing and a tab bar that takes a tap. Here the account's registered home is applied
// before Zam restores its last room, the frame comes off once the app's own shell has drawn
// the same thing underneath (what was typed goes to the real composer, and is sent if its
// send button was pressed; a tab that was tapped is the one the app opens on), and the page
// for the next launch is saved as the app is left. Every account has one from a moment
// after its shell first shows: while the app shows nothing a launch opens on, the page is
// its tab bar alone. Without a frame (a launch within that moment of signing in), Zam's
// splash is a spinner with no text.
import { patchComponent, type Component } from "#components";
import { homeKey, landOnHome, pruneHomes, readHome } from "#home";
import {
  captureDom,
  LAUNCH_REGION,
  LAUNCH_SCROLL,
  SKIP,
  themeColor,
  type LaunchDom,
  type LaunchPage,
} from "#launch-page";
import LaunchSplash from "#launch-splash";
import { importModule, requireModule } from "#registry";
import { inUse, watchInput } from "#turns";

/** The app's shell has drawn what the frame shows once nothing in it has changed for this long, */
const QUIET_MS = 50;
/** or this long after its composer came up: sync goes on changing the app long after. */
const SETTLE_MS = 160;
/**
 * The frame waits this long, once the shell is ready, for the conversation under it to come
 * to rest: the app opens a room on the messages it has saved and then loads older ones,
 * which moves what's in view.
 */
const TIMELINE_MS = 2000;
/** The frame comes off this long after the shell mounted, whatever it shows. */
const SHELL_TIMEOUT_MS = 6000;
/** Longer when something was typed into it and there's no composer yet to take it. */
const TYPED_TIMEOUT_MS = 45_000;
/**
 * A page is saved this long after the app last changed, and no more often than the second:
 * copying the app's DOM takes a moment, and the save that matters is the one as it's left.
 */
const SAVE_QUIET_MS = 1500;
const SAVE_INTERVAL_MS = 60_000;
/** A save that's due while the page is in use is tried again this much later. */
const SAVE_RETRY_MS = 400;
/** The largest page the shell keeps (launch-frame.ts in @-/com.leonsilicon.zami.shell). */
const MAX_PAGE_LENGTH = 2_800_000;
/** Zami's tab bar (navigation.css): the chrome every launch of an account opens with. */
const CHROME = ".zami-tab-bar";
/** The tab a launch opens on (the `zam.tab-navigation` codemod's `interfaceState.zamiTab`). */
const LAUNCH_TAB = "home";

/** The launch frame the shell drew (launch-frame.ts in @-/com.leonsilicon.zami.shell). */
interface LaunchFrame {
  element: HTMLElement;
  /** Whose page it drew, and whether it drew only the page's chrome. */
  userId: string;
  chrome: boolean;
  /** The tab that was tapped in it, if one was. */
  tab: string | null;
  composer: HTMLElement | null;
  /** What the composer held when the frame was drawn. */
  composerText: string;
  roomId: string | null;
  sendRequested: boolean;
  text(): string;
  dismiss(fade?: boolean): void;
}

declare global {
  var __zamiLaunch: LaunchFrame | null | undefined;
  var ReactNativeWebView: { postMessage(message: string): void } | undefined;
}

interface Account {
  userId: string;
}

interface AuthModule {
  auth: { userId: string | null };
  loadStoredSession(): Account | null;
}

interface RoomsState {
  activeRoomId: string | null;
  activeSpaceId: string | null;
  showInbox: boolean;
  draftDm: object | null;
}

function authModule(): AuthModule | null {
  try {
    return requireModule("$lib/stores/auth.svelte") as unknown as AuthModule;
  } catch {
    return null;
  }
}

/** The account that's signed in, or about to be restored. */
export function activeUserId(): string | null {
  const module = authModule();
  if (!module) return null;
  try {
    return module.auth.userId ?? module.loadStoredSession()?.userId ?? null;
  } catch {
    return null;
  }
}

/** A step of the launch, on the performance timeline (`zami-launch:…`). */
function mark(step: string): void {
  try {
    performance.mark(`zami-launch:${step}`);
  } catch {
    // No performance timeline: nothing to measure with.
  }
}

/** This build of the web app: its entry chunks, whose names are hashes of their content. */
function buildKey(): string {
  return [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')]
    .map((link) => new URL(link.href, location.href).pathname)
    .filter((path) => path.includes("/entry/"))
    .toSorted()
    .join("|");
}

/** The app's shell, once it has mounted. */
function shell(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-zam-region="app"]');
}

/** The composer the app shows, if it shows one. */
function liveComposer(app: HTMLElement): HTMLElement | null {
  const composer = app.querySelector<HTMLElement>(
    '[data-zam-region="composer"] [contenteditable="true"]',
  );
  // (No boxes: it, or something around it, is `display: none`.)
  return composer?.getClientRects().length ? composer : null;
}

function roomsState(): RoomsState | null {
  try {
    return requireModule("$lib/stores/rooms.svelte").roomsState as RoomsState;
  } catch {
    return null;
  }
}

interface InterfaceState {
  isMobile: boolean;
  leftOpen: boolean;
  modal: unknown;
  /** The tab the app shows (the `zam.tab-navigation` codemod). */
  zamiTab?: string;
}

function interfaceState(): InterfaceState | null {
  try {
    return requireModule("$lib/stores/interface.svelte").interfaceState as InterfaceState;
  } catch {
    return null;
  }
}

/** Opens the app on the tab that was tapped in the frame; true while it shows another. */
function carryTab(frame: LaunchFrame): boolean {
  const ui = interfaceState();
  if (frame.tab === null || !ui || typeof ui.zamiTab !== "string") return false;
  if (ui.zamiTab !== frame.tab) ui.zamiTab = frame.tab;
  return frame.tab !== LAUNCH_TAB;
}

/**
 * What the app shows as a page is saved, for the picture the shell takes of its window
 * (launch-snapshot.ts in @-/com.leonsilicon.zami.shell).
 */
interface LaunchView {
  /** Names what the page shows: a picture of the same thing can stand in for it. */
  key: string;
  /** Whether the page is all of what a launch opens on, not just its chrome. */
  whole: boolean;
  /** Whether the window shows the page and nothing else: no dialog is over the app. */
  shown: boolean;
  /** Names how the app looks (its theme): a picture of another look is forgotten. */
  look: string;
  /** The top of the chrome, from the top of the page (CSS pixels). */
  chromeTop: number | null;
  /** The colour that stands in for the page where only its chrome is shown. */
  background: string;
}

/**
 * Tells the shell which page the next launch opens on (null: none; left out: the one it
 * has), and what the app shows of it now.
 */
function postLaunchPage(page: string | null | undefined, view?: LaunchView): void {
  try {
    globalThis.ReactNativeWebView?.postMessage(
      JSON.stringify(
        page === undefined
          ? { type: "zami", event: "launchView", view }
          : { type: "zami", event: "launchPage", page, view },
      ),
    );
  } catch (error) {
    console.warn("[zami] couldn't save the launch page", error);
  }
}

/** How many points of the window, across and down, are tried for something over the app. */
const COVER_POINTS = [6, 14] as const;

/**
 * Whether something outside the app's shell is over it: a dialog, a viewer, a banner. The
 * page is a copy of the shell alone, so a picture of the window isn't of the page then.
 */
function covered(app: HTMLElement): boolean {
  const [across, down] = COVER_POINTS;
  for (let row = 0; row < down; row++) {
    for (let column = 0; column < across; column++) {
      const top = document.elementFromPoint(
        ((column + 0.5) * innerWidth) / across,
        ((row + 0.5) * innerHeight) / down,
      );
      // (Nothing there but the document: the shell doesn't reach it, and nothing else does.)
      if (top && top !== document.body && top !== document.documentElement && !app.contains(top)) {
        return true;
      }
    }
  }
  return false;
}

let sendTitle = "";

/**
 * Puts what was typed into the frame's composer into the app's own, with the keyboard if it
 * was up, and presses send if the frame's send button was.
 */
function carryComposer(frame: LaunchFrame, app: HTMLElement): void {
  const from = frame.composer;
  if (!from) return;
  const typed = frame.text();
  const focused = document.activeElement === from;
  if (typed === frame.composerText && !focused) return;
  // What was typed is for the room the frame showed.
  if (roomsState()?.activeRoomId !== frame.roomId) return;
  const to = liveComposer(app);
  if (!to) return;
  // Before the frame goes: taking the focused element away would close the keyboard.
  to.focus();
  const selection = getSelection();
  if (!selection) return;
  selection.selectAllChildren(to);
  if (typed === frame.composerText) {
    selection.collapseToEnd();
    return;
  }
  // As typing does it, so the composer's own handlers see it. (Deprecated, but the one way
  // to insert into an editable as the user would.)
  document.execCommand("insertText", false, typed);
  if (!frame.sendRequested || !sendTitle) return;
  const press = (): boolean => {
    for (const button of app.querySelectorAll<HTMLButtonElement>(
      '[data-zam-region="composer"] button[title]',
    )) {
      if (button.title !== sendTitle || button.disabled) continue;
      button.click();
      return true;
    }
    return false;
  };
  // Once the composer has enabled its button for the text it now holds: in microtasks, so
  // the message is queued before sync starts replaying (which holds the main thread).
  void Promise.resolve()
    .then(() => Promise.resolve())
    .then(() => {
      if (!press()) setTimeout(press, 50);
    });
}

/** The messages of a timeline (Zam's MessageItem). */
const MESSAGE = "[data-event-id]";

/** How many of a room's newest messages a launch shows without scrolling, at most. */
const SHOWN_MESSAGES = 30;

interface TimelineEvent {
  isBeingDecrypted(): boolean;
}

/** What the frame's hand-over asks of Zam's client (and of `zam.defer-replay-crypto`). */
interface ClientModule {
  getRoom(roomId: string): { getLiveTimeline(): { getEvents(): TimelineEvent[] } } | null;
  isRoomCachedOnly(roomId: string): boolean;
  isSavedSyncReplaying?(): boolean;
}

/**
 * Whether the room the app shows is the one a launch ends up showing. The app is drawn
 * first from the room's saved stand-in, whose messages are still encrypted, and the sync
 * saved on the device is replayed right after (the open room first): until that room has
 * taken the stand-in's place and its newest messages are read, what's under the frame
 * isn't what the frame shows.
 */
function roomAtRest(): boolean {
  const roomId = roomsState()?.activeRoomId;
  if (!roomId) return true;
  try {
    const client = requireModule("$lib/matrix/client") as unknown as ClientModule;
    if (client.isSavedSyncReplaying?.() && client.isRoomCachedOnly(roomId)) return false;
    const events = client.getRoom(roomId)?.getLiveTimeline().getEvents() ?? [];
    return !events.slice(-SHOWN_MESSAGES).some((event) => event.isBeingDecrypted());
  } catch {
    // (Zam's client isn't what this expects: the frame goes by what's drawn.)
    return true;
  }
}

/**
 * Whether the app's timeline has come to rest as a launch shows one: with messages, at its
 * newest (unless the frame's wasn't), and nothing still loading in view.
 */
function timelineAtRest(app: HTMLElement, atNewest: boolean): boolean {
  const timeline = app.querySelector<HTMLElement>('[data-zam-region="timeline"]');
  if (!timeline?.querySelector(MESSAGE)) return false;
  if (atNewest && timeline.scrollHeight - timeline.clientHeight - timeline.scrollTop >= 8) {
    return false;
  }
  const { top, bottom } = timeline.getBoundingClientRect();
  return [...timeline.querySelectorAll('[role="status"]')].every((status) => {
    const box = status.getBoundingClientRect();
    return box.height === 0 || box.bottom <= top || box.top >= bottom;
  });
}

/**
 * Calls `done` once the shell shows what the frame does: a composer, if the frame has one
 * (and shows it: a tab that was tapped has none), in an app that has stopped changing (a
 * plugin may still be laying its own view over it), with its conversation at rest if the
 * frame shows one.
 */
function whenShellReady(frame: LaunchFrame, done: (app: HTMLElement | null) => void): void {
  const started = performance.now();
  let changed = started;
  let readyAt: number | undefined;
  // (The frame's conversation, if it shows one with messages in it.)
  const timeline =
    [...frame.element.querySelectorAll<HTMLElement>(`[${LAUNCH_REGION}="timeline"]`)].find(
      (region) => region.querySelector(MESSAGE) !== null,
    ) ?? null;
  const atNewest = timeline?.getAttribute(LAUNCH_SCROLL)?.endsWith(",end") ?? false;
  const observer = new MutationObserver((records) => {
    if (records.some((record) => !frame.element.contains(record.target))) {
      changed = performance.now();
    }
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  });
  const check = () => {
    const now = performance.now();
    const app = shell();
    // (After the shell has mounted: as it mounts, it opens on its first tab.)
    const away = app !== null && carryTab(frame);
    const ready = app !== null && (frame.composer === null || away || liveComposer(app) !== null);
    if (!ready) readyAt = undefined;
    else if (readyAt === undefined) {
      readyAt = now;
      mark("ready");
    }
    const rested =
      timeline === null ||
      away ||
      (app !== null && timelineAtRest(app, atNewest) && roomAtRest()) ||
      (readyAt !== undefined && now - readyAt >= TIMELINE_MS);
    const settled =
      readyAt !== undefined && rested && (now - changed >= QUIET_MS || now - readyAt >= SETTLE_MS);
    const typed = frame.sendRequested || frame.text() !== frame.composerText;
    const timeout = typed ? TYPED_TIMEOUT_MS : SHELL_TIMEOUT_MS;
    if (settled || now - started >= timeout) {
      observer.disconnect();
      done(app);
    } else setTimeout(check, 20);
  };
  setTimeout(check, 20);
}

let lastSaved: string | undefined;
/** What the shell was last told the app shows of its page. */
let lastView: string | undefined;
/**
 * The page the shell holds: whose it is (the account a frame was drawn from, or saved for
 * since), and how the app looked as it was saved (unknown for a page of another run).
 */
let held: { userId: string; look: string | null } | undefined;

/** How the app looks, whatever it shows: its theme. A page of another look isn't kept. */
function look(): string {
  const root = document.documentElement;
  const attributes = [...root.attributes]
    .filter(({ name }) => name.startsWith("data-"))
    .map(({ name, value }) => `${name}=${value}`);
  return JSON.stringify([attributes, root.style.cssText, themeColor()]);
}

/** A short name for a long string (FNV-1a). */
function digest(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/** Saves the app as it is now: the page the next launch opens on. */
function save(): void {
  // (Only the Zami app's shell keeps a page.)
  if (globalThis.__zamiLaunch || !globalThis.ReactNativeWebView) return;
  const app = shell();
  const userId = authModule()?.auth.userId;
  const rooms = roomsState();
  const ui = interfaceState();
  if (!app || !userId || !rooms || !ui) return;
  const home = readHome(localStorage, userId);
  // A launch opens on the first tab, with the drawer shut and nothing over the app, in the
  // registered home if there's one.
  const opensHere =
    !document.querySelector(`[${SKIP}]`) &&
    !(ui.isMobile && ui.leftOpen) &&
    !ui.modal &&
    (!home ||
      (rooms.activeRoomId === home.roomId &&
        (rooms.activeSpaceId ?? null) === home.spaceId &&
        !rooms.showInbox &&
        !rooms.draftDm));
  const options = { sendTitle, chrome: CHROME, tab: LAUNCH_TAB };
  const looks = look();
  const post = (dom: LaunchDom, chrome: boolean): boolean => {
    const roomId = chrome ? null : rooms.activeRoomId;
    const view: LaunchView = {
      key: JSON.stringify([userId, roomId]),
      whole: !chrome,
      shown: !covered(app),
      look: digest(looks),
      chromeTop: app.querySelector(CHROME)?.getBoundingClientRect().top ?? null,
      background: dom.chromeBackground ?? getComputedStyle(app).backgroundColor,
    };
    const shown = JSON.stringify([userId, roomId, innerWidth, dom]);
    if (shown === lastSaved) {
      // The same page, which the window may show differently now: a dialog over it has gone.
      if (JSON.stringify(view) !== lastView) {
        lastView = JSON.stringify(view);
        postLaunchPage(undefined, view);
      }
      return true;
    }
    const page: LaunchPage = {
      ...dom,
      userId,
      build: buildKey(),
      roomId,
      home: home !== null,
      homeKey: homeKey(localStorage, userId),
      until: home?.until ?? null,
      width: innerWidth,
      height: innerHeight,
      savedAt: Date.now(),
      ...(chrome ? { chrome } : {}),
    };
    const json = JSON.stringify(page);
    if (json.length > MAX_PAGE_LENGTH) return false;
    lastSaved = shown;
    lastView = JSON.stringify(view);
    held = { userId, look: looks };
    postLaunchPage(json, view);
    mark("saved");
    return true;
  };
  if (opensHere) {
    const dom = captureDom(app, options);
    if (dom && post(dom, false)) return;
  }
  // Somewhere else for now (or showing more than can be kept): the last page of where a
  // launch opens stays, while the app still looks like it. An account without one still
  // opens on its tab bar.
  if (held?.userId === userId && (held.look === null || held.look === looks)) return;
  const dom = captureDom(app, { ...options, chromeOnly: true });
  if (dom) post(dom, true);
}

let saving = false;

/** Keeps the saved page current: when the app is left, and a moment after it changes. */
function startSaving(): void {
  if (saving) return;
  saving = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saved = -SAVE_INTERVAL_MS;
  const saveNow = () => {
    clearTimeout(timer);
    timer = undefined;
    saved = performance.now();
    try {
      save();
    } catch (error) {
      console.warn("[zami] couldn't save the launch page", error);
    }
  };
  // Copying the app's DOM holds the page's thread for a moment: not while it's in use.
  const saveWhenQuiet = () => {
    if (inUse()) timer = setTimeout(saveWhenQuiet, SAVE_RETRY_MS);
    else saveNow();
  };
  const schedule = () => {
    if (timer !== undefined || document.visibilityState === "hidden") return;
    const wait = Math.max(SAVE_QUIET_MS, SAVE_INTERVAL_MS - (performance.now() - saved));
    timer = setTimeout(saveWhenQuiet, wait);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveNow();
  });
  addEventListener("pagehide", saveNow);
  new MutationObserver(schedule).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  schedule();
}

/** A component that tells `signal` when the app draws it. */
function signalling(signal: () => void) {
  return (Original: Component): Component =>
    (anchor, props) => {
      try {
        signal();
      } catch (error) {
        console.error("[zami] the launch frame failed", error);
      }
      return Original(anchor, props);
    };
}

function onShell(): void {
  mark("shell");
  const frame = globalThis.__zamiLaunch;
  if (!frame) {
    startSaving();
    return;
  }
  whenShellReady(frame, (app) => {
    try {
      // (What was typed stays in the frame's room: a tab that was tapped shows none.)
      if (app?.isConnected && !carryTab(frame)) carryComposer(frame, app);
    } finally {
      mark("handoff");
      // Nothing to fade to when both show the same thing, and a fade would dim the keyboard's
      // composer for a moment.
      frame.dismiss(false);
      startSaving();
    }
  });
}

async function onLogin(): Promise<void> {
  // Not restoring after all (signed out, or the session is gone).
  globalThis.__zamiLaunch?.dismiss(false);
  const module = await importModule("$lib/stores/accounts.svelte");
  const { registry } = module.accountsState as { registry: { accounts: Account[] } };
  const userIds = registry.accounts.map((account) => account.userId);
  // An empty registry may be one Zam is about to recover (its registry backup).
  if (userIds.length > 0 || !activeUserId()) {
    pruneHomes(localStorage, userIds);
    pruneOutboxes(userIds);
  }
  // An account that signs out leaves no page behind.
  if (!activeUserId()) {
    held = undefined;
    lastSaved = undefined;
    lastView = undefined;
    postLaunchPage(null);
  }
}

/** Removes the unsent messages of accounts that aren't signed in here any more. */
function pruneOutboxes(userIds: readonly string[]): void {
  // (`zam.send-before-sync` keeps Zam's outbox under this key, per account.)
  const prefix = "zami_outbox:";
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(prefix) && !userIds.includes(key.slice(prefix.length))) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Storage is off: there's nothing kept in it.
  }
}

async function applyRegisteredHome(): Promise<void> {
  await importModule("$lib/stores/auth.svelte");
  const userId = activeUserId();
  // Adding an account or returning from OAuth shows the sign-in form.
  const parameters = new URLSearchParams(location.search);
  if (!userId || parameters.has("add") || parameters.has("state")) return;
  const home = readHome(localStorage, userId);
  if (home) landOnHome(localStorage, userId, home);
}

/**
 * Applies the registered home and follows which of its three views the root page draws.
 * Resolves once the components are patched, which is before the app's first render (Zam's
 * `init` hook).
 */
export async function startLaunch(): Promise<void> {
  // From the start: what a launch has to do gives way to what the page is asked to do.
  watchInput();
  // The page the shell holds is the one this launch's frame was drawn from, whoever's it is.
  const frame = globalThis.__zamiLaunch;
  held = frame ? { userId: frame.userId, look: null } : undefined;

  // Remove the obsolete HTML snapshot cache. An older tab can hold the database
  // open, so its deletion runs independently of startup.
  try {
    indexedDB.deleteDatabase("zami-launch");
  } catch {
    // Storage may be unavailable.
  }

  try {
    await applyRegisteredHome();
  } catch (error) {
    console.error("[zami] couldn't restore the registered home", error);
  }

  try {
    const { t } = (await importModule("$lib/i18n/index")) as {
      t(this: void, key: string): string;
    };
    sendTitle = t("messageInput.sendMessage");
    // The app's root page chooses between these three. They're loaded here so that each is
    // patched before the page draws one.
    const splash = "$lib/components/layout/Splash.svelte";
    const login = "$lib/components/layout/LoginView.svelte";
    const appShell = "$lib/components/layout/AppShell.svelte";
    await Promise.all([importModule(splash), importModule(login), importModule(appShell)]);
    patchComponent(
      splash,
      (Original) => (anchor, props) =>
        LaunchSplash(anchor, { Original, label: t("common.loading"), props }),
    );
    patchComponent(
      login,
      signalling(() => {
        void onLogin().catch((error: unknown) => {
          console.error("[zami] couldn't clean up after signed-out accounts", error);
        });
      }),
    );
    patchComponent(appShell, signalling(onShell));
  } catch (error) {
    // The app starts as Zam does, splash and all.
    console.error("[zami] couldn't prepare the startup views", error);
    globalThis.__zamiLaunch?.dismiss(false);
  }
}
