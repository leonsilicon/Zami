// The messages between the page (bootstrap.ts) and React Native (bridge.ts). The Capacitor
// ones are Capacitor's own native bridge protocol.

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

function parseLaunchView(value: unknown): LaunchView | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { key, whole, shown, look, chromeTop, background } = value as Record<string, unknown>;
  if (
    typeof key !== "string" ||
    typeof whole !== "boolean" ||
    typeof shown !== "boolean" ||
    typeof look !== "string" ||
    typeof background !== "string"
  ) {
    return undefined;
  }
  return {
    key,
    whole,
    shown,
    look,
    chromeTop: typeof chromeTop === "number" && Number.isFinite(chromeTop) ? chromeTop : null,
    background,
  };
}

export function parsePageMessage(raw: string): PageMessage | null {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof message !== "object" || message === null) return null;
  const record = message as Record<string, unknown>;
  if (
    record.type === "capacitor" &&
    typeof record.callbackId === "string" &&
    typeof record.pluginId === "string" &&
    typeof record.methodName === "string"
  ) {
    const options =
      typeof record.options === "object" && record.options !== null
        ? (record.options as Record<string, unknown>)
        : {};
    return {
      type: "capacitor",
      callbackId: record.callbackId,
      pluginId: record.pluginId,
      methodName: record.methodName,
      options,
    };
  }
  if (record.type === "zami" && record.event === "debug" && typeof record.id === "string") {
    return {
      type: "zami",
      event: "debug",
      id: record.id,
      value: record.value,
      ...(typeof record.error === "string" ? { error: record.error } : {}),
    };
  }
  if (
    record.type === "zami" &&
    record.event === "launchPage" &&
    (typeof record.page === "string" || record.page === null)
  ) {
    const view = record.page === null ? undefined : parseLaunchView(record.view);
    return { type: "zami", event: "launchPage", page: record.page, ...(view ? { view } : {}) };
  }
  if (record.type === "zami" && record.event === "launchView") {
    const view = parseLaunchView(record.view);
    return view ? { type: "zami", event: "launchView", view } : null;
  }
  if (record.type === "zami" && record.event === "launchDrawn") {
    return { type: "zami", event: "launchDrawn" };
  }
  if (record.type === "zami" && record.event === "launchUndrawn") {
    return { type: "zami", event: "launchUndrawn" };
  }
  if (record.type === "zami" && record.event === "theme" && typeof record.color === "string") {
    return { type: "zami", event: "theme", color: record.color };
  }
  if (
    record.type === "zami" &&
    record.event === "bottomInset" &&
    typeof record.id === "number" &&
    Number.isSafeInteger(record.id) &&
    record.id > 0 &&
    (record.kind === "drawer" || record.kind === "sheet") &&
    typeof record.width === "number" &&
    Number.isFinite(record.width) &&
    record.width >= 0 &&
    typeof record.color === "string" &&
    typeof record.opacity === "number" &&
    record.opacity >= 0 &&
    record.opacity <= 1
  ) {
    return {
      type: "zami",
      event: "bottomInset",
      id: record.id,
      kind: record.kind,
      width: record.width,
      color: record.color,
      opacity: record.opacity,
    };
  }
  return null;
}
