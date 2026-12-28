// The shell's parts, put together: the bridge and its plugins, what the page's messages do,
// and the state the screen is drawn from (shell.tsx). There is one for as long as the app
// runs; web views come and go in it (web-view-state.ts).
import * as Application from "expo-application";
import { AppState, Platform } from "react-native";
import { createAppPlugin } from "#app-plugin";
import { bootstrapScript } from "#bootstrap";
import { Bridge, resultScript } from "#bridge";
import { createBrowserPlugin } from "#browser-plugin";
import { argb } from "#color";
import { createShellDebug, receiveDebug } from "#debug";
import { launchFrameScript } from "#launch-frame";
import { hideLaunchSnapshot, saveLaunchSnapshot } from "#launch-snapshot";
import { readLaunchPage, readTheme, saveLaunchPage, saveTheme, serveScripts } from "#launch-store";
import { createMediaSaverPlugin } from "#media-saver-plugin";
import { ZamiShellNative } from "#native";
import { originOf } from "#origin";
import { PageReceiver } from "#page-receiver";
import { createPreferencesPlugin } from "#preferences-plugin";
import type { BottomInsetMessage, LaunchView } from "#protocol";
import { createPushNotificationsPlugin } from "#push-notifications-plugin";
import { createStore } from "#store";
import { createUnifiedPushPlugin } from "#unified-push-plugin";
import { WebViewLifecycle } from "#web-view-state";
import { createZamiPlugin } from "#zami-plugin";

/** Zami Paper’s initial color, until a page has reported the saved appearance. */
const DEFAULT_THEME = "#ffffff";

/** What a page that doesn't say what the app shows is taken to show: nothing to picture. */
const NO_VIEW: LaunchView = {
  key: "",
  whole: false,
  shown: false,
  look: "",
  chromeTop: null,
  background: "",
};

/** Where the web app is loaded from. */
export interface WebAppSource {
  url: string;
  origin: string;
  /**
   * The scripts the page runs before its own, for a page the shell doesn't serve itself
   * (a dev URL): the web view adds them. The native side serves the bundled app's.
   */
  injected: string | null;
}

/** What the shell draws its window with, which the launch snapshot is taken of. */
export interface ShellWindow {
  /** The web view's top, from the top of the window. */
  top: number;
  /** The keyboard is up: the web view is shorter than at a launch. */
  keyboard: boolean;
}

/** The web view's side of the shell, while there is one. */
export interface ShellWebView {
  injectJavaScript(script: string): void;
}

/**
 * Where the web app comes from: in a debug build, EXPO_PUBLIC_ZAMI_WEB_URL (`vpx _web serve`
 * on this machine) if set, so a new web build needs no native rebuild; otherwise the build
 * in the app's bundle. Null if the app has none.
 */
function webAppSource(bootstrap: string): WebAppSource | null {
  const devUrl = __DEV__ ? process.env.EXPO_PUBLIC_ZAMI_WEB_URL : undefined;
  const url = devUrl || ZamiShellNative.webAppURL();
  const origin = url === null ? null : originOf(url);
  if (url === null || origin === null) return null;
  // (A page the native side doesn't serve: its launch page is the one this run started with.)
  const injected = devUrl ? bootstrap + launchFrameScript(readLaunchPage()) : null;
  return { url, origin, injected };
}

export type Shell = ReturnType<typeof createShell>;

export function createShell() {
  let webView: ShellWebView | null = null;
  let canGoBack = false;
  let roomInView: string | null = null;
  let window: ShellWindow = { top: 0, keyboard: false };
  const inject = (script: string): void => webView?.injectJavaScript(script);
  /** Tells the page whether the keyboard is up: its tab bar gives its room to the composer. */
  const tellKeyboard = (): void =>
    inject(
      `document.documentElement.toggleAttribute("data-zami-keyboard",${window.keyboard});true;`,
    );

  // (The colour the last run's page had: this launch's hasn't loaded yet.)
  const theme = createStore(readTheme() ?? DEFAULT_THEME);
  /** What the page's panels paint along the bottom edge, which the native inset continues. */
  const surfaces = createStore<readonly BottomInsetMessage[]>([]);
  const lifecycle = new WebViewLifecycle();

  const app = createAppPlugin({ canGoBack: () => canGoBack });
  const bridge = new Bridge(
    [
      app.plugin,
      createBrowserPlugin({ onRedirect: (url) => app.openUrl(url) }),
      createPreferencesPlugin(),
      createMediaSaverPlugin(),
      createPushNotificationsPlugin({
        roomInView: () => (AppState.currentState === "active" ? roomInView : null),
      }),
      // Public iOS builds load only built-ins and have no general-purpose native bridge.
      ...(Platform.OS === "ios" && !__DEV__ ? [] : [createZamiPlugin()]),
      // Only Zam's Android code asks it (where Capacitor's platform is "android").
      ...(Platform.OS === "android" ? [createUnifiedPushPlugin()] : []),
    ],
    (result) => inject(resultScript(result)),
  );
  const bootstrap = bootstrapScript({
    platform: Platform.OS,
    appId: Application.applicationId,
    headers: bridge.headers,
  });
  // Served to the bundled web app's pages before anything else they run.
  serveScripts(bootstrap);
  const source = webAppSource(bootstrap);

  const debug = __DEV__ ? createShellDebug(inject) : null;
  if (debug !== null) Object.assign(globalThis, { __zamiShell: debug });

  const saveSnapshot = (view: LaunchView | null): void =>
    saveLaunchSnapshot(view, { ...window, theme: theme.get() });

  const receiver =
    source === null
      ? null
      : new PageReceiver({
          origin: source.origin,
          bridge,
          handlers: {
            documentChanged: () => {
              surfaces.set([]);
              roomInView = null;
              if (window.keyboard) tellKeyboard();
            },
            theme: ({ color }) => {
              if (color === theme.get() || argb(color) === null) return;
              theme.set(color);
              saveTheme(color);
            },
            bottomInset: (surface) => {
              const others = surfaces.get().filter(({ id }) => id !== surface.id);
              const visible =
                surface.width > 0 && surface.opacity > 0 && argb(surface.color) !== null;
              if (visible) surfaces.set([...others, surface]);
              else if (others.length < surfaces.get().length) surfaces.set(others);
            },
            roomInView: ({ roomId }) => {
              roomInView = roomId;
            },
            launchPage: ({ page, view }) => {
              saveLaunchPage(page);
              // The window shows what the page saved: the next launch's first frame is a
              // picture of it.
              saveSnapshot(page === null ? null : (view ?? NO_VIEW));
            },
            launchView: ({ view }) => saveSnapshot(view),
            // The launch frame is on screen: show it, without waiting for the page to load.
            launchDrawn: () => lifecycle.drawn(),
            launchUndrawn: () => lifecycle.undrawn(),
            debug: (message) => {
              if (debug !== null) receiveDebug(debug, message);
            },
          },
        });

  return {
    source,
    theme,
    surfaces,
    lifecycle,
    /** Takes a message from the web view, from a frame at `url`. */
    receive: (raw: string, url: string): void => receiver?.receive(raw, url),
    /** The web view on screen (null once it has gone). */
    attach: (next: ShellWebView | null): void => {
      webView = next;
    },
    /** The web view's process has gone, and the page with it. */
    webViewGone(): void {
      receiver?.end();
      canGoBack = false;
      lifecycle.gone();
    },
    /** The page couldn't be loaded. */
    webViewFailed(reason: string): void {
      receiver?.end();
      canGoBack = false;
      lifecycle.failed(reason);
    },
    setCanGoBack(value: boolean): void {
      canGoBack = value;
    },
    setWindow(next: ShellWindow): void {
      const changed = next.keyboard !== window.keyboard;
      window = next;
      if (changed) tellKeyboard();
    },
    /** Starts what runs for as long as the app is drawn; returns how to stop. */
    start(): () => void {
      const stopBridge = bridge.start();
      const stopLifecycle = lifecycle.start();
      // The web view has painted (or there's none to wait for): it shows what this launch's
      // picture of the window did.
      const uncovered = (): void => {
        if (!lifecycle.state.get().covered) hideLaunchSnapshot();
      };
      const stopWatching = lifecycle.state.subscribe(uncovered);
      uncovered();
      if (source === null) hideLaunchSnapshot();
      return () => {
        stopWatching();
        stopLifecycle();
        stopBridge();
      };
    },
  };
}
