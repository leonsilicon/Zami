// The shell's native module (ios/, android/): it serves Zam's web app from the app's bundle
// at an origin of its own, through react-native-webview's hooks
// (configs/patches/codemods/react-native-webview), and keeps the picture of the app's window
// that a launch shows before React Native has started (launch-snapshot.ts).
import { requireNativeModule } from "expo";

/** What the window shows as a picture is taken of it, in the window's own coordinates. */
export interface LaunchSnapshotView {
  /** Names what the window shows: a picture of the same thing can stand in for it. */
  key: string;
  /** Whether the page is all of what a launch opens on, not just its chrome. */
  whole: boolean;
  /** Whether the window shows the page as a launch does: not over a keyboard. */
  shown: boolean;
  /** Names how the app looks (its theme): a picture of another look is forgotten. */
  look: string;
  /** The top of the web view, and of the page's chrome in it, from the top of the window. */
  contentTop: number;
  chromeTop: number | null;
  /** The page's colour (0xAARRGGBB), which stands in for what a picture doesn't show. */
  background: number;
}

interface ZamiShellModule {
  /** Where the bundled web app is served (zami://localhost/, https://localhost/); null without one. */
  webAppURL(): string | null;
  /**
   * The script the web app's pages run before their own: served as /__zami/start.js, which
   * the served HTML loads first (Zam's CSP allows same-origin scripts, not inline ones).
   */
  setStartScript(script: string): void;
  /**
   * Keeps a picture of the window for the next launch's first frame, if it shows `view`
   * whole; resolves true if it took one. Without a new picture, the one that's kept stands
   * in for the same view, and otherwise keeps only its chrome (or goes, if the app looks
   * different now).
   */
  saveLaunchSnapshot(view: LaunchSnapshotView): Promise<boolean>;
  /** Forgets the picture. */
  clearLaunchSnapshot(): Promise<void>;
  /** Takes this launch's picture off the window, once the web view shows what it has drawn. */
  hideLaunchSnapshot(): Promise<void>;
}

export const ZamiShellNative = requireNativeModule<ZamiShellModule>("ZamiShell");
