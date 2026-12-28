// Capacitor's App plugin (@capacitor/app), as far as Zam uses it: for sign-in callbacks
// (`appUrlOpen`, `getLaunchUrl`) and Android's back button.
import { BackHandler, Linking, Platform } from "react-native";
import type { PluginEvents, ShellPlugin } from "#bridge";

export interface AppPlugin {
  plugin: ShellPlugin;
  /**
   * Hands a URL the app was opened with to Zam (`appUrlOpen`), once: a sign-in callback can
   * arrive both from the browser session and as a deep link.
   */
  openUrl(url: string): void;
}

/** How long a URL counts as already handed over. */
const DUPLICATE_URL_MS = 10_000;

export function createAppPlugin(): AppPlugin {
  let events: PluginEvents | null = null;
  const recentUrls = new Map<string, number>();
  /** The document that's told what the app was launched with. */
  let launchDocument: string | null = null;

  function openUrl(url: string): void {
    const now = Date.now();
    for (const [seen, at] of recentUrls) if (now - at > DUPLICATE_URL_MS) recentUrls.delete(seen);
    if (recentUrls.has(url)) return;
    recentUrls.set(url, now);
    events?.emit("appUrlOpen", { url }, { retain: true });
  }

  const plugin: ShellPlugin = {
    name: "App",
    methods: {
      // To the launch's own document alone: one that's loaded later in the run (an account
      // switch, a new web process) would follow the same link again.
      getLaunchUrl: async (_options, { document }) => {
        launchDocument ??= document;
        if (document !== launchDocument) return undefined;
        const url = await Linking.getInitialURL();
        return url ? { url } : undefined;
      },
      // iOS has no way for an app to quit or hide itself.
      exitApp: () => {
        if (Platform.OS === "android") BackHandler.exitApp();
      },
    },
    start(pluginEvents) {
      events = pluginEvents;
      const links = Linking.addEventListener("url", ({ url }) => openUrl(url));
      // With no listener, the back button does what it does in any app.
      const back = BackHandler.addEventListener("hardwareBackPress", () => {
        if (pluginEvents.listenerCount("backButton") === 0) return false;
        pluginEvents.emit("backButton");
        return true;
      });
      return () => {
        links.remove();
        back.remove();
        events = null;
      };
    },
  };
  return { plugin, openUrl };
}
