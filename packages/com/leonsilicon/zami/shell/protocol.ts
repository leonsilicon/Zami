// The messages between the page (bootstrap.ts) and React Native (controller.ts, bridge.ts).
// The Capacitor ones are Capacitor's own native bridge protocol.
//
// Everything the page sends is in an envelope that names the document it's from
// (`{ document, message }`): the web view shows one document after another (a reload, an
// account switch, a new web process), and what belongs to one of them (its listeners, the
// answers to its calls, the panels it paints) must never reach the next.

/** How the page calls a plugin method: and awaits a result, or keeps getting them. */
export type MethodReturnType = "promise" | "callback";

export interface PluginMethodHeader {
  name: string;
  rtype: MethodReturnType;
}

/** A plugin the native side implements, as `window.Capacitor.PluginHeaders` lists it. */
export interface PluginHeader {
  name: string;
  methods: PluginMethodHeader[];
}

/** The page calling a plugin method. */
export interface CapacitorCall {
  type: "capacitor";
  callbackId: string;
  pluginId: string;
  methodName: string;
  options: Record<string, unknown>;
}

/** The page's theme colour changed. */
export interface ThemeMessage {
  type: "zami";
  event: "theme";
  color: string;
}

/** The visible paint from one web panel along the bottom edge. */
export interface BottomInsetMessage {
  type: "zami";
  event: "bottomInset";
  id: number;
  kind: "drawer" | "sheet";
  width: number;
  color: string;
  opacity: number;
}

/** The conversation on screen changed (null: none is). */
export interface RoomInViewMessage {
  type: "zami";
  event: "roomInView";
  roomId: string | null;
}

/** The result of code a debug build evaluated in the page (debug.ts). */
export interface DebugMessage {
  type: "zami";
  event: "debug";
  id: string;
  value?: unknown;
  error?: string;
}

/**
 * What the app shows as it saves a launch page, for the picture the shell takes of its
 * window then (launch-snapshot.ts).
 */
export interface LaunchView {
  /** Names what the page shows: a picture of the same thing can stand in for it. */
  key: string;
  /** Whether the page is all of what a launch opens on, not just its chrome. */
  whole: boolean;
  /** Whether the window shows the page and nothing else: no dialog is over the app. */
  shown: boolean;
  /** Names how the app looks (its theme): a picture of another look is forgotten. */
  look: string;
  /** The top of the chrome (the tab bar), from the top of the page (CSS pixels). */
  chromeTop: number | null;
  /** The colour that stands in for the page where only its chrome is shown. */
  background: string;
}

/** The app as it looks now, for the next launch to open on (launch-frame.ts); null forgets it. */
export interface LaunchPageMessage {
  type: "zami";
  event: "launchPage";
  page: string | null;
  view?: LaunchView;
}

/** The app shows the page it last saved differently now: a dialog over it came or went. */
export interface LaunchViewMessage {
  type: "zami";
  event: "launchView";
  view: LaunchView;
}

/** The launch frame has painted: the web view has something to show before the app has loaded. */
export interface LaunchDrawnMessage {
  type: "zami";
  event: "launchDrawn";
}

/** This launch has no frame to draw: the web view shows the page once it has loaded. */
export interface LaunchUndrawnMessage {
  type: "zami";
  event: "launchUndrawn";
}

export type PageMessage =
  | CapacitorCall
  | ThemeMessage
  | BottomInsetMessage
  | RoomInViewMessage
  | DebugMessage
  | LaunchPageMessage
  | LaunchViewMessage
  | LaunchDrawnMessage
  | LaunchUndrawnMessage;

export interface CallError {
  message: string;
  code?: string;
  data?: unknown;
}

/** A result for the page (`window.Capacitor.fromNative`). */
export interface CallResult {
  callbackId: string;
  pluginId: string;
  methodName: string;
  success: boolean;
  /** Keep the callback for more results: a listener's events. */
  save?: boolean;
  data?: unknown;
  error?: CallError;
}

/** A message, and the document it's from (the id its bootstrap gave it). */
export interface PageEnvelope {
  document: string;
  message: PageMessage;
}

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields => typeof value === "object" && value !== null;
const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => Number.isFinite(value);

function parseLaunchView(value: unknown): LaunchView | null {
  if (!isRecord(value)) return null;
  const { key, whole, shown, look, chromeTop, background } = value;
  if (
    !isText(key) ||
    typeof whole !== "boolean" ||
    typeof shown !== "boolean" ||
    !isText(look) ||
    !isText(background)
  ) {
    return null;
  }
  return { key, whole, shown, look, chromeTop: isNumber(chromeTop) ? chromeTop : null, background };
}

function parseCall(fields: Fields): CapacitorCall | null {
  const { callbackId, pluginId, methodName, options } = fields;
  if (!isText(callbackId) || !isText(pluginId) || !isText(methodName)) return null;
  return {
    type: "capacitor",
    callbackId,
    pluginId,
    methodName,
    options: isRecord(options) ? options : {},
  };
}

type ZamiMessage = Exclude<PageMessage, CapacitorCall>;

/** How each of the shell's own messages is read; null for one that isn't what it says. */
const ZAMI_EVENTS: {
  [Event in ZamiMessage["event"]]: (
    fields: Fields,
  ) => Omit<Extract<ZamiMessage, { event: Event }>, "type" | "event"> | null;
} = {
  theme: ({ color }) => (isText(color) ? { color } : null),
  bottomInset: ({ id, kind, width, color, opacity }) =>
    Number.isSafeInteger(id) &&
    (id as number) > 0 &&
    (kind === "drawer" || kind === "sheet") &&
    isNumber(width) &&
    width >= 0 &&
    isText(color) &&
    isNumber(opacity) &&
    opacity >= 0 &&
    opacity <= 1
      ? { id: id as number, kind, width, color, opacity }
      : null,
  roomInView: ({ roomId }) => (roomId === null || isText(roomId) ? { roomId } : null),
  debug: ({ id, value, error }) =>
    isText(id) ? { id, value, ...(isText(error) ? { error } : {}) } : null,
  launchPage: ({ page, view }) => {
    if (page === null) return { page };
    if (!isText(page)) return null;
    const shown = parseLaunchView(view);
    return { page, ...(shown ? { view: shown } : {}) };
  },
  launchView: ({ view }) => {
    const shown = parseLaunchView(view);
    return shown && { view: shown };
  },
  launchDrawn: () => ({}),
  launchUndrawn: () => ({}),
};

function parseMessage(fields: Fields): PageMessage | null {
  if (fields.type === "capacitor") return parseCall(fields);
  const { event } = fields;
  if (fields.type !== "zami" || !isText(event) || !Object.hasOwn(ZAMI_EVENTS, event)) return null;
  const parsed = ZAMI_EVENTS[event as ZamiMessage["event"]](fields);
  return parsed && ({ type: "zami", event, ...parsed } as PageMessage);
}

/** Reads what the page posted; null for anything that isn't one of the messages above. */
export function parsePageMessage(raw: string): PageEnvelope | null {
  let envelope: unknown;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(envelope) || !isRecord(envelope.message)) return null;
  const { document } = envelope;
  if (!isText(document) || document === "") return null;
  const message = parseMessage(envelope.message);
  return message && { document, message };
}
