// Where the shell keeps the launch page between launches (launch-frame.ts): natively, so a
// launch reads it at once and puts it in the script the page runs first. The page's own
// storage would need the page's code to have loaded. The page's theme colour is kept the
// same way, for what the shell draws before the page has reported it.
import Storage from "expo-sqlite/kv-store";
import { MAX_LAUNCH_PAGE_LENGTH } from "#launch-frame";

const KEY = "zami.launchPage";
const THEME_KEY = "zami.theme";

/** The saved launch page (its JSON), read synchronously as the shell starts. */
export function readLaunchPage(): string | null {
  try {
    return Storage.getItemSync(KEY);
  } catch {
    // No page: the launch shows the app's own spinner.
    return null;
  }
}

/** Keeps `page` for the next launch; null forgets the one that's kept. */
export function saveLaunchPage(page: string | null): void {
  const saved =
    page === null || page.length > MAX_LAUNCH_PAGE_LENGTH
      ? Storage.removeItemAsync(KEY)
      : Storage.setItemAsync(KEY, page);
  void saved.catch((error: unknown) => {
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
