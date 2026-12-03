// The launch snapshot: a picture of the app's window as a launch opens on it, which the
// native module shows from the launch's first frame (ios/ZamiLaunchSnapshot.swift,
// android/…/ZamiLaunchSnapshot.kt). A launch frame needs a web view to be drawn in
// (launch-frame.ts), and a web view needs React Native to have started and its own process
// to have loaded the page; the picture is on screen before any of that.
//
// The shell takes one whenever the page saves what the next launch opens on, while the
// window shows exactly that. A picture whose page has since changed keeps its chrome (the
// tab bar), over the page's colour.
import { processColor } from "react-native";
import { ZamiShellNative } from "#native";
import type { LaunchView } from "#protocol";

/** Where the web view is in the window, and what's around it. */
export interface LaunchWindow {
  /** The web view's top, from the top of the window. */
  top: number;
  /** The page's theme colour, which the shell draws around the web view. */
  theme: string;
  /** The keyboard is up: the web view is shorter than at a launch. */
  keyboard: boolean;
}

function warn(error: unknown): void {
  console.warn("[zami-shell] the launch snapshot failed", error);
}

/** A colour as 0xAARRGGBB, or null if it isn't a plain one. */
export function argb(color: string): number | null {
  const value = processColor(color);
  return typeof value === "number" ? value >>> 0 : null;
}

/**
 * Keeps a picture of the window for the next launch, now that the page has saved what it
 * opens on (`view`; null: nothing, the account signed out).
 */
export function saveLaunchSnapshot(view: LaunchView | null, window: LaunchWindow): void {
  try {
    if (view === null) {
      void ZamiShellNative.clearLaunchSnapshot().catch(warn);
      return;
    }
    void ZamiShellNative.saveLaunchSnapshot({
      key: view.key,
      whole: view.whole,
      shown: view.shown && !window.keyboard,
      look: view.look,
      contentTop: window.top,
      chromeTop: view.chromeTop === null ? null : window.top + view.chromeTop,
      background: argb(view.background) ?? argb(window.theme) ?? 0xffffffff,
    }).catch(warn);
  } catch (error) {
    // (A native build older than this code has no snapshot to keep.)
    warn(error);
  }
}

/** Takes this launch's picture off: the web view has painted. */
export function hideLaunchSnapshot(): void {
  try {
    void ZamiShellNative.hideLaunchSnapshot().catch(warn);
  } catch (error) {
    warn(error);
  }
}
