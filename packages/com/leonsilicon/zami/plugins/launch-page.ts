// The launch page: the app as it looks now, kept as HTML for the next launch to open on. The
// shell draws it before any of the web app's code has loaded (@-/com.leonsilicon.zami.shell,
// launch-frame.ts), over the session restore, and launch.ts takes it off once the app's own
// shell has drawn the same thing underneath. It's a copy of the app's DOM (Zam's stylesheets
// style it as they did the original), with what a copy can't keep made static: images
// become data: URLs, what was hidden or off to a side of the screen is left out, and
// nothing in it does anything except the composer, which takes typing, its send button, and
// the tabs.
//
// What every launch of an account opens with, whatever else it shows, is the page's chrome
// (Zami's tab bar). A launch that doesn't open on the page still draws that, and when the
// app shows nothing a launch opens on, the chrome alone is the page.

/** A saved launch page: what the shell's launch frame reads. */
export interface LaunchPage {
  userId: string;
  /** The room it shows. */
  roomId: string | null;
  /** The account's registered home as storage had it (home.ts), which a launch must still have. */
  homeKey: string;
  /** When the home it shows expires (ms since the epoch), if it does. */
  until: number | null;
  /** The page's width: a launch at another one lays it out differently. */
  width: number;
  html: string;
  /** The `<style>` elements of the page (plugins' and themes'), as text. */
  styles: string[];
  /** The stylesheets the page had loaded. */
  stylesheets: string[];
  /** `<html>`'s `data-` attributes, which plugins' styles select on. */
  rootAttributes: Record<string, string>;
  /** The page's theme colour, which the shell draws around the web view. */
  themeColor: string | null;
  /** The chrome's own colour, which stands in for the page where only the chrome is drawn. */
  chromeBackground: string | null;
  /** The page holds only its chrome: what was around it isn't what a launch opens on. */
  chrome?: boolean;
}

/** The DOM of a launch page: what `captureDom` returns of a `LaunchPage`. */
export type LaunchDom = Pick<
  LaunchPage,
  "html" | "styles" | "stylesheets" | "rootAttributes" | "themeColor" | "chromeBackground"
>;

/** What `captureDom` is told about the app. */
export interface CaptureOptions {
  /** The title of the composer's send button, which the copy marks. */
  sendTitle?: string;
  /** Selects the app's chrome, which the copy marks. */
  chrome?: string;
  /** Keep the chrome alone: the rest keeps its boxes, without what's in them. */
  chromeOnly?: boolean;
  /** The tab a launch opens on (`data-zami-tab`), which the copy's tab bar shows as current. */
  tab?: string;
}

const REGION = "data-zam-region";
/** Zam's regions in a launch page: plugins looking for the app's own mustn't find the copy. */
export const LAUNCH_REGION = "data-zami-launch-region";
/** Where a scrolled element of the page was: `top,left,end` (`end` if it was at its end). */
export const LAUNCH_SCROLL = "data-zami-launch-scroll";
/** The copy of the composer's send button, which the launch frame listens to. */
export const LAUNCH_SEND = "data-zami-launch-send";
/** The copy of the app's chrome, which the launch frame keeps when it draws nothing else. */
export const LAUNCH_CHROME = "data-zami-launch-chrome";
/** A tab of the tab bar, in the app and in its copy: the launch frame takes a tap on one. */
export const TAB = "data-zami-tab";
/** A plugin marks the app with it while it shows what a launch doesn't open on. */
export const SKIP = "data-zami-launch-skip";

const DROPPED = new Set(["SCRIPT", "NOSCRIPT", "IFRAME", "VIDEO", "AUDIO", "OBJECT", "EMBED"]);
/** All the images of a page, as data: URLs. */
const IMAGE_BUDGET = 600_000;
const MAX_HTML = 1_800_000;
const MAX_STYLES = 400_000;
const MAX_IMAGE_SIDE = 800;
/** Up to this many pixels an image is checked for transparency (and kept as PNG if it has any). */
const ALPHA_SCAN_PIXELS = 160 * 160;

/** A message of a timeline (Zam's MessageItem). */
const MESSAGE = "[data-event-id]";
/** A message further out of view than this many screens is kept as an empty box. */
const MESSAGE_SCREENS = 1.5;

/** The images of the last capture, which are mostly the next one's too (within the budget). */
let lastImages = new Map<string, string>();

interface CaptureState {
  imageBudget: number;
  /** This capture's images by source and size; null for one that can't be read. */
  images: Map<string, string | null>;
  viewport: { width: number; height: number };
  chrome: string | undefined;
  chromeOnly: boolean;
}

/** The size an image is kept at: as it's shown, and no larger than that needs. */
function keptSize(image: HTMLImageElement, rect: DOMRect): { width: number; height: number } {
  const density = Math.min(globalThis.devicePixelRatio || 1, 2);
  const natural = Math.max(image.naturalWidth, image.naturalHeight);
  const shown = Math.max(rect.width, rect.height) * density;
  const scale = Math.min(1, Math.min(MAX_IMAGE_SIDE, Math.max(shown, 16)) / natural);
  return {
    width: Math.max(1, Math.round(image.naturalWidth * scale)),
    height: Math.max(1, Math.round(image.naturalHeight * scale)),
  };
}

/** A data: URL of an image at a size, or null if it can't be read (another origin's). */
function imageData(image: HTMLImageElement, width: number, height: number): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  try {
    context.drawImage(image, 0, 0, width, height);
    const webp = canvas.toDataURL("image/webp", 0.8);
    // (A browser that can't write WebP answers with a PNG.)
    if (webp.startsWith("data:image/webp")) return webp;
    if (width * height <= ALPHA_SCAN_PIXELS) {
      const pixels = context.getImageData(0, 0, width, height).data;
      for (let index = 3; index < pixels.length; index += 4) {
        if (pixels[index]! < 250) return webp;
      }
    }
    return canvas.toDataURL("image/jpeg", 0.8);
  } catch {
    return null;
  }
}

function copyImage(image: HTMLImageElement, copy: HTMLImageElement, state: CaptureState): void {
  copy.removeAttribute("srcset");
  copy.removeAttribute("loading");
  const source = image.currentSrc || image.src;
  if (!source) return;
  const rect = image.getBoundingClientRect();
  const blank = () => {
    // Its box stays, so nothing around it moves.
    copy.removeAttribute("src");
    copy.style.width = `${rect.width}px`;
    copy.style.height = `${rect.height}px`;
    copy.style.visibility = "hidden";
  };
  const near =
    rect.bottom > -state.viewport.height &&
    rect.top < state.viewport.height * 2 &&
    rect.right > -state.viewport.width &&
    rect.left < state.viewport.width * 2;
  if (!near) return blank();
  let data: string | null = null;
  if (source.startsWith("data:")) data = source;
  else if (image.complete && image.naturalWidth > 0) {
    const { width, height } = keptSize(image, rect);
    const key = `${width}x${height} ${source}`;
    const kept = state.images.get(key) ?? lastImages.get(key);
    // (Reading an image and writing it as text is most of what a capture costs.)
    data = kept ?? (state.images.has(key) ? null : imageData(image, width, height));
    state.images.set(key, data);
  }
  if (data === null) {
    // Another origin's image can't be read, but its URL may still load at launch. A blob:
    // URL dies with this page.
    if (/^https?:/.test(source)) copy.setAttribute("src", source);
    else blank();
    return;
  }
  if (data.length > state.imageBudget) return blank();
  state.imageBudget -= data.length;
  copy.setAttribute("src", data);
}

function copyElement(element: Element, state: CaptureState, inSvg: boolean): Element | null {
  if (DROPPED.has(element.tagName)) return null;
  // What isn't drawn isn't kept: a plugin may hide whole panels of the app with a style
  // that the copy's renamed regions wouldn't match.
  if (!inSvg && getComputedStyle(element).display === "none") return null;
  const copy = element.cloneNode(false) as Element;
  // (A copy of the list: it changes as attributes are removed.)
  for (const { name } of Array.from(copy.attributes)) {
    if (name.startsWith("on")) copy.removeAttribute(name);
  }
  const region = copy.getAttribute(REGION);
  if (region !== null) {
    copy.removeAttribute(REGION);
    copy.setAttribute(LAUNCH_REGION, region);
  }
  if (state.chrome !== undefined) {
    if (element.matches(state.chrome)) copy.setAttribute(LAUNCH_CHROME, "");
    // Outside the chrome, a page of chrome alone keeps the boxes that hold the chrome in
    // place, and nothing of what was in them.
    else if (state.chromeOnly && !element.closest(state.chrome)) {
      if (element.querySelector(state.chrome) === null) {
        if (element instanceof HTMLElement) (copy as HTMLElement).style.visibility = "hidden";
        return copy;
      }
    }
  }
  if (element instanceof HTMLElement) {
    // A message far up the conversation isn't in a launch's first frame, and there can be
    // hundreds of them. Its box is kept, so what's in view stays where it is.
    if (element.matches(MESSAGE) && element.closest(`[${REGION}="timeline"]`)) {
      const rect = element.getBoundingClientRect();
      const reach = state.viewport.height * MESSAGE_SCREENS;
      if (rect.bottom < -reach || rect.top > state.viewport.height + reach) {
        const box = copy as HTMLElement;
        box.style.boxSizing = "border-box";
        box.style.height = `${rect.height}px`;
        box.style.minHeight = `${rect.height}px`;
        return copy;
      }
    }
    // A region that's off to a side of the screen (a closed drawer) isn't in a launch's
    // first frame. Its box is kept, so nothing around it moves, without what's in it: at a
    // phone's width the room list is most of the page, and the launch reads all of it
    // before it can load the app.
    if (region !== null) {
      const rect = element.getBoundingClientRect();
      const offToASide = rect.right <= 0 || rect.left >= state.viewport.width;
      if (offToASide && rect.width > 0 && rect.height > 0) {
        const box = copy as HTMLElement;
        box.style.width = `${rect.width}px`;
        box.style.height = `${rect.height}px`;
        return copy;
      }
    }
    const { scrollTop, scrollLeft, scrollHeight, clientHeight } = element;
    if (scrollTop !== 0 || scrollLeft !== 0 || region === "timeline") {
      const atEnd = scrollHeight - clientHeight - scrollTop < 8;
      copy.setAttribute(LAUNCH_SCROLL, `${scrollTop},${scrollLeft},${atEnd ? "end" : ""}`);
    }
    if (element instanceof HTMLImageElement) {
      copyImage(element, copy as HTMLImageElement, state);
      return copy;
    }
  }
  const svg = inSvg || element.tagName.toLowerCase() === "svg";
  for (const child of element.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      copy.append(document.createTextNode(child.nodeValue ?? ""));
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const childCopy = copyElement(child as Element, state, svg);
      if (childCopy) copy.append(childCopy);
    }
  }
  return copy;
}

/**
 * The app's DOM as a launch page, or null if it's too large to keep (or, for a page of
 * chrome alone, if the app shows none).
 */
export function captureDom(app: HTMLElement, options: CaptureOptions = {}): LaunchDom | null {
  const { sendTitle, chrome, chromeOnly = false, tab } = options;
  if (chromeOnly && (chrome === undefined || app.querySelector(chrome) === null)) return null;
  const state: CaptureState = {
    imageBudget: IMAGE_BUDGET,
    images: new Map(),
    viewport: { width: innerWidth, height: innerHeight },
    chrome,
    chromeOnly,
  };
  let keptBudget = IMAGE_BUDGET;
  const copy = copyElement(app, state, false);
  if (!copy) return null;
  copy.removeAttribute(SKIP);
  if (sendTitle) {
    for (const button of copy.querySelectorAll(`[${LAUNCH_REGION}="composer"] button[title]`)) {
      if (button.getAttribute("title") === sendTitle) button.setAttribute(LAUNCH_SEND, "");
    }
  }
  if (tab !== undefined) {
    for (const button of copy.querySelectorAll(`[${LAUNCH_CHROME}] [${TAB}]`)) {
      if (button.getAttribute(TAB) === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  }
  lastImages = new Map(
    [...state.images].filter((entry): entry is [string, string] => {
      const [, data] = entry;
      if (data === null || data.length > keptBudget) return false;
      keptBudget -= data.length;
      return true;
    }),
  );
  const html = copy.outerHTML;
  if (html.length > MAX_HTML) return null;

  const styles: string[] = [];
  let styleSize = 0;
  for (const style of document.querySelectorAll("style")) {
    const css = style.textContent ?? "";
    if (!css.trim() || app.contains(style) || style.closest("[data-zami-launch]")) continue;
    styleSize += css.length;
    if (styleSize > MAX_STYLES) break;
    styles.push(css);
  }
  const stylesheets = [...loadedStylesheets()];
  const rootAttributes: Record<string, string> = {};
  for (const { name, value } of document.documentElement.attributes) {
    if (name.startsWith("data-")) rootAttributes[name] = value;
  }
  const bar = chrome === undefined ? null : app.querySelector(chrome);
  return {
    html,
    styles,
    stylesheets,
    rootAttributes,
    themeColor: themeColor(),
    chromeBackground: bar ? getComputedStyle(bar).backgroundColor : null,
  };
}

/** The page's theme colour (`<meta name="theme-color">`, which Zam keeps to its theme). */
export function themeColor(): string | null {
  return document.querySelector('meta[name="theme-color"]')?.getAttribute("content") ?? null;
}

/** The stylesheets the document has loaded, as paths of this origin. */
function loadedStylesheets(): Set<string> {
  const paths = new Set<string>();
  for (const link of document.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')) {
    const url = new URL(link.href, location.href);
    if (url.origin === location.origin) paths.add(url.pathname);
  }
  return paths;
}

/** What a composer holds, as text. */
export function composerText(composer: HTMLElement): string {
  return composer.innerText.replace(/\n$/, "");
}
