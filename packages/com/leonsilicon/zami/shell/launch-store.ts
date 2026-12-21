// What the shell keeps between launches, natively, so a launch has it at once (the page's
// own storage would need the page's code to have loaded):
//
// - The launch page (launch-frame.ts), as a file. The native side serves it to the page
//   itself, so a launch never brings it into JavaScript: it can be megabytes.
// - The page's theme colour, for what the shell draws before the page has reported it.
import Storage from "expo-sqlite/kv-store";
import { LAUNCH_FRAME_SOURCE, MAX_LAUNCH_PAGE_LENGTH } from "#launch-frame";
import { ZamiShellNative } from "#native";

const THEME_KEY = "zami.theme";
/** Where the launch page was kept until the native side had it. */
const OLD_PAGE_KEY = "zami.launchPage";

/** Has the native side serve the bootstrap, and the launch frame after it, to its pages. */
export function serveScripts(bootstrap: string): void {
  ZamiShellNative.setScripts(bootstrap, LAUNCH_FRAME_SOURCE);
  void Storage.removeItemAsync(OLD_PAGE_KEY).catch(() => {});
}

/** The saved launch page (its JSON). */
export function readLaunchPage(): string | null {
  return ZamiShellNative.launchPage();
}

/** Keeps `page` for the next launch; null forgets the one that's kept. */
export function saveLaunchPage(page: string | null): void {
  const kept = page !== null && page.length <= MAX_LAUNCH_PAGE_LENGTH ? page : null;
  void ZamiShellNative.setLaunchPage(kept).catch((error: unknown) => {
    console.warn("[zami-shell] couldn't save the launch page", error);
  });
}

/** The theme colour the page last reported, read synchronously as the shell starts. */
export function readTheme(): string | null {
  try {
    return Storage.getItemSync(THEME_KEY);
  } catch {
    return null;
  }
}

export function saveTheme(color: string): void {
  void Storage.setItemAsync(THEME_KEY, color).catch((error: unknown) => {
    console.warn("[zami-shell] couldn't save the theme colour", error);
  });
}
