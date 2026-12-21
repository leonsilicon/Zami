// The launch frame in a page's place: which launches it draws the saved page on, what it
// tells the shell, and how the app takes it off. (A stand-in DOM: the copy of the app it
// draws is checked in a browser.)
import assert from "node:assert/strict";
import { createContext, runInContext } from "node:vm";
import { test } from "vite-plus/test";
import { launchFrameScript } from "#launch-frame";
import { parsePageMessage } from "#protocol";

/** What the shell makes of a message, once it's out of its envelope. */
function read(message: object): unknown {
  return parsePageMessage(JSON.stringify({ document: "page", message }))?.message ?? null;
}

const USER = "@alice:example.org";
const HOME = { roomId: "!today:example.org", spaceId: null, until: 5000, pluginId: "leon" };

/** The app's shell as a page keeps it: what it showed, over its tab bar. */
const HTML =
  '<div data-zami-launch-region="app" class="flex flex-col">' +
  '<div class="flex-1"><div data-zami-launch-region="composer">' +
  '<div contenteditable="false">Draft</div><button data-zami-launch-send disabled="">Send</button>' +
  "</div></div>" +
  '<nav class="zami-tab-bar" data-zami-launch-chrome>' +
  '<button data-zami-tab="home" aria-current="page"><span>Home</span></button>' +
  '<button data-zami-tab="settings"><span>Settings</span></button>' +
  "</nav></div>";

const page = {
  userId: USER,
  roomId: HOME.roomId,
  homeKey: JSON.stringify(HOME),
  until: 5000,
  width: 390,
  html: HTML,
  styles: [".leon-home {}"],
  stylesheets: ["/_app/immutable/assets/app.css"],
  rootAttributes: { "data-theme": "paper" },
  themeColor: "#ffffff",
  chromeBackground: "rgb(250, 250, 250)",
};

/** One compound of a selector: `tag[name][name="value"][name~="word"]`. */
function matchesCompound(element: FakeElement, compound: string): boolean {
  const tag = /^[a-z]+/i.exec(compound)?.[0];
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  for (const [, name, operator, value] of compound.matchAll(/\[([\w-]+)(?:(~?=)"([^"]*)")?\]/g)) {
    const actual = element.attributes[name!];
    if (actual === undefined) return false;
    if (operator === "=" && actual !== value) return false;
    if (operator === "~=" && !actual.split(" ").includes(value!)) return false;
  }
  return true;
}

/** The DOM the launch frame uses, and no more of it. */
class FakeElement {
  attributes: Record<string, string> = {};
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  listeners: Record<string, ((event: unknown) => void)[]> = {};
  removed = false;
  /** How far it's scrolled, of the height of what's in it. */
  scrollTop = 0;
  scrollLeft = 0;
  scrollHeight = 900;
  text = "";
  rel = "";
  href = "";
  tagName: string;
  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value;
  }
  getAttribute(name: string) {
    return this.attributes[name] ?? null;
  }
  hasAttribute(name: string) {
    return name in this.attributes;
  }
  removeAttribute(name: string) {
    delete this.attributes[name];
  }
  appendChild(child: FakeElement) {
    child.parent?.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this;
    this.children.push(child);
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  get parentElement() {
    return this.parent;
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }
  set textContent(value: string) {
    this.children = [];
    this.text = value;
  }
  get innerText() {
    return this.textContent;
  }
  set innerHTML(html: string) {
    this.textContent = "";
    parseInto(this, html);
  }
  addEventListener(type: string, listener: (event: unknown) => void) {
    (this.listeners[type] ??= []).push(listener);
  }
  /** This element and its ancestors, from it up. */
  lineage(): FakeElement[] {
    return [this, ...(this.parent?.lineage() ?? [])];
  }
  /** A click on this element, as its ancestors' listeners see it. */
  click() {
    const event = { target: this, stopPropagation() {}, preventDefault() {} };
    for (const element of this.lineage()) {
      for (const listener of element.listeners.click ?? []) listener(event);
    }
  }
  contains(other: FakeElement | null): boolean {
    return other?.lineage().includes(this) ?? false;
  }
  matches(selector: string): boolean {
    const compounds = selector.trim().split(/\s+/);
    if (!matchesCompound(this, compounds.pop()!)) return false;
    let ancestor = this.parent;
    for (let compound = compounds.pop(); compound !== undefined; compound = compounds.pop()) {
      while (ancestor && !matchesCompound(ancestor, compound)) ancestor = ancestor.parent;
      if (!ancestor) return false;
      ancestor = ancestor.parent;
    }
    return true;
  }
  closest(selector: string): FakeElement | null {
    return this.lineage().find((element) => element.matches(selector)) ?? null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  blur() {}
  remove() {
    this.removed = true;
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
}

/** Reads well-formed markup into `root`: elements with quoted attributes, and text. */
function parseInto(root: FakeElement, html: string): void {
  let open = root;
  for (const [, close, tag, attributes, text] of html.matchAll(
    /<(\/)?([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/gi,
  )) {
    if (text !== undefined) open.text += text;
    else if (close) open = open.parent ?? root;
    else {
      const element = new FakeElement(tag!);
      for (const [, name, value] of attributes!.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        element.attributes[name!] = value ?? "";
      }
      open.appendChild(element);
      open = element;
    }
  }
}

interface Launch {
  width?: number;
  now?: number;
  search?: string;
  activeUserId?: string | null;
  homes?: Record<string, unknown>;
  /** Leaves the page the frame was drawn from in the window's `page`. */
  keep?: boolean;
}

interface Frame {
  element: FakeElement;
  userId: string;
  chrome: boolean;
  roomId: string | null;
  tab: string | null;
  composer: FakeElement | null;
  sendRequested: boolean;
  dismiss(fade?: boolean): void;
}

function launch(saved: unknown, options: Launch = {}) {
  const posted: unknown[] = [];
  const timers: (() => void)[] = [];
  const root = new FakeElement("html");
  const head = new FakeElement("head");
  const body = new FakeElement("body");
  const meta = new FakeElement("meta");
  meta.attributes = { name: "theme-color", content: "#313338" };
  head.appendChild(meta);
  root.appendChild(head);
  root.appendChild(body);
  const storage: Record<string, string> = {
    matrix_accounts: JSON.stringify({
      version: 1,
      activeUserId: options.activeUserId === undefined ? USER : options.activeUserId,
      accounts: [],
    }),
    zami_home: JSON.stringify(options.homes ?? { [USER]: HOME }),
  };
  const window: Record<string, unknown> = {
    JSON,
    URL,
    URLSearchParams,
    Object,
    Array,
    Number,
    Math,
    Date: { now: () => options.now ?? 2000 },
    Element: FakeElement,
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: (callback: () => void) => timers.push(callback),
    clearTimeout: () => {},
    requestAnimationFrame: (callback: () => void) => callback(),
    performance: { mark: () => {} },
    innerWidth: options.width ?? 390,
    location: { href: "zami://localhost/", search: options.search ?? "" },
    localStorage: { getItem: (key: string) => storage[key] ?? null },
    __zamiShell: { post: (message: object) => posted.push(read(message)) },
    document: {
      body,
      head,
      documentElement: root,
      activeElement: null,
      createElement: (tag: string) => new FakeElement(tag),
      querySelector: (selector: string) => root.querySelector(selector),
      querySelectorAll: (selector: string) => root.querySelectorAll(selector),
      addEventListener: () => {},
    },
  };
  window.window = window;
  const script = launchFrameScript(options.keep ? "(window.page = PAGE)" : JSON.stringify(saved));
  runInContext(
    script.replace("PAGE", () => JSON.stringify(saved)),
    createContext(window),
  );
  const frame = window.__zamiLaunch as Frame | null | undefined;
  return { frame, posted, timers, body, root, head, meta, window };
}

/** The frame's element for `selector`. */
function find(frame: Frame, selector: string): FakeElement {
  const element = frame.element.querySelector(selector);
  assert.ok(element, selector);
  return element;
}

test("a launch of the same account, width and home opens on the saved page", () => {
  const { frame, posted, body, root, head, meta } = launch(page);
  assert.ok(frame);
  assert.equal(body.children[0], frame.element);
  assert.equal(frame.chrome, false);
  assert.equal(frame.userId, USER);
  assert.equal(frame.roomId, HOME.roomId);
  // The page's own styles come with it, and the stylesheet the launch hasn't loaded yet.
  assert.equal(frame.element.children[0]?.textContent, ".leon-home {}");
  assert.equal(head.children.at(-1)?.href, "/_app/immutable/assets/app.css");
  assert.equal(root.attributes["data-theme"], "paper");
  // The shell draws the page's own colour around it, not the document's default.
  assert.equal(meta.attributes.content, "#ffffff");
  // Its composer takes typing, and its send button a press.
  assert.equal(frame.composer?.attributes.contenteditable, "true");
  assert.equal(find(frame, "[data-zami-launch-send]").hasAttribute("disabled"), false);
  // Once it has painted, the shell shows the web view.
  assert.deepEqual(posted, [{ type: "zami", event: "launchDrawn" }]);
});

test("what was scrolled is put where it was, and a conversation at its newest message", () => {
  const html =
    '<div data-zami-launch-region="timeline" data-zami-launch-scroll="640,0,end">Newest</div>' +
    '<div data-zami-launch-scroll="120,5,">List</div>';
  const { frame } = launch({ ...page, html });
  assert.ok(frame);
  const [timeline, list] = frame.element.querySelectorAll("[data-zami-launch-scroll]");
  // (Its end, wherever that is at this launch's height.)
  assert.equal(timeline?.scrollTop, 900);
  assert.deepEqual([list?.scrollTop, list?.scrollLeft], [120, 5]);
});

test("the app takes the frame off", () => {
  const { frame, body, window } = launch(page);
  assert.ok(frame);
  frame.dismiss(false);
  assert.equal(frame.element.removed, true);
  assert.deepEqual(body.children, []);
  assert.equal(window.__zamiLaunch, null);
});

/** What a launch that doesn't open on the page draws of it: its tab bar, where it was. */
function assertChromeOnly(frame: Frame | null | undefined): void {
  assert.ok(frame);
  assert.equal(frame.chrome, true);
  assert.equal(frame.roomId, null);
  assert.equal(frame.composer, null);
  // What was above the bar keeps its box and loses what was in it, over the bar's colour.
  const app = find(frame, '[data-zami-launch-region="app"]');
  const [above, bar] = app.children;
  assert.equal(above?.style.visibility, "hidden");
  assert.equal(above?.textContent, "");
  assert.equal(bar?.textContent, "HomeSettings");
  assert.equal(bar?.style.visibility, undefined);
  assert.equal(app.style.backgroundColor, "rgb(250, 250, 250)");
}

test("another account's or width's page gives its tab bar, as does one past its time", () => {
  assertChromeOnly(launch(page, { activeUserId: "@bob:example.org" }).frame);
  assertChromeOnly(launch(page, { width: 844 }).frame);
  const late = launch(page, { now: 5000 });
  assertChromeOnly(late.frame);
  assert.deepEqual(late.posted, [{ type: "zami", event: "launchDrawn" }]);
});

test("a home that changed or went gives the old one's tab bar, not its page", () => {
  const moved = { ...HOME, roomId: "!tomorrow:example.org" };
  assertChromeOnly(launch(page, { homes: { [USER]: moved } }).frame);
  assertChromeOnly(launch(page, { homes: {} }).frame);
  // Without a home, the page is where the app was left.
  const left = { ...page, home: false, homeKey: "null", until: null };
  assert.equal(launch(left, { homes: {} }).frame?.chrome, false);
  assertChromeOnly(launch(left).frame);
});

test("a page of the tab bar alone is drawn as it is", () => {
  const { frame } = launch({ ...page, roomId: null, chrome: true });
  assertChromeOnly(frame);
});

/** What a launch with no frame tells the shell, which then shows the page as it loads. */
const UNDRAWN = [{ type: "zami", event: "launchUndrawn" }];

test("a page without a tab bar isn't drawn for a launch it doesn't fit", () => {
  const bare = { ...page, html: "<div>Home</div>" };
  assert.ok(launch(bare).frame);
  const other = launch(bare, { width: 844 });
  assert.equal(other.frame, undefined);
  assert.deepEqual(other.body.children, []);
  assert.deepEqual(other.posted, UNDRAWN);
});

test("a tap on a tab marks it, and the page gives way to it", () => {
  const { frame } = launch(page);
  assert.ok(frame);
  assert.equal(frame.tab, null);
  const app = find(frame, '[data-zami-launch-region="app"]');
  const above = app.children[0];
  const home = find(frame, '[data-zami-tab="home"]');
  const settings = find(frame, '[data-zami-tab="settings"]');

  // (The tap lands on what's in the button.)
  settings.children[0]?.click();
  assert.equal(frame.tab, "settings");
  assert.equal(settings.attributes["aria-current"], "page");
  assert.equal(home.hasAttribute("aria-current"), false);
  assert.equal(above?.style.visibility, "hidden");
  assert.equal(app.style.backgroundColor, "rgb(250, 250, 250)");
  // What it showed is still there, for a tap back on its tab.
  assert.equal(above?.textContent, "DraftSend");

  home.click();
  assert.equal(frame.tab, "home");
  assert.equal(home.attributes["aria-current"], "page");
  assert.equal(above?.style.visibility, "");
  assert.equal(app.style.backgroundColor, "");
});

test("no account to restore shows the sign-in form, not a tab bar", () => {
  assert.equal(launch(page, { activeUserId: null }).frame, undefined);
  assert.deepEqual(launch(page, { activeUserId: null }).posted, UNDRAWN);
});

test("signing in or adding an account shows the sign-in form, not the page", () => {
  assert.equal(launch(page, { search: "?add" }).frame, undefined);
  assert.equal(launch(page, { search: "?state=abc&code=def" }).frame, undefined);
  assert.deepEqual(launch(page, { search: "?add" }).posted, UNDRAWN);
});

test("the page's text isn't kept once it's drawn", () => {
  const saved = structuredClone(page);
  const { window } = launch(saved, { keep: true });
  const drawn = window.page as typeof page;
  assert.deepEqual([drawn.html, drawn.styles.length], ["", 0]);
});

test("a launch without a page, or with something else, says there's no frame", () => {
  for (const saved of [null, "not a page", {}]) {
    const { frame, posted } = launch(saved);
    assert.equal(frame, undefined);
    assert.deepEqual(posted, UNDRAWN);
  }
});

test("a frame the app never takes over goes by itself, later if something was typed in it", () => {
  const { frame, timers } = launch(page);
  assert.ok(frame?.composer);
  frame.composer.children = [];
  frame.composer.textContent = "Typed";
  assert.equal(timers.length, 1);
  timers[0]!();
  assert.equal(frame.element.removed, false);
  timers[1]!();
  assert.equal(frame.element.style.opacity, "0");

  const untouched = launch(page);
  untouched.timers[0]!();
  assert.equal(untouched.frame?.element.style.opacity, "0");
});

test("the page's launch messages are read", () => {
  const messages = [
    { type: "zami", event: "launchPage", page: "{}" },
    { type: "zami", event: "launchPage", page: null },
    { type: "zami", event: "launchDrawn" },
    { type: "zami", event: "launchUndrawn" },
    { type: "zami", event: "roomInView", roomId: "!a:example.org" },
    { type: "zami", event: "roomInView", roomId: null },
  ];
  for (const message of messages) assert.deepEqual(read(message), message);
  assert.equal(read({ type: "zami", event: "launchPage", page: 1 }), null);
  assert.equal(read({ type: "zami", event: "constructor" }), null);
  // Everything comes in an envelope that says which document it's from.
  assert.equal(parsePageMessage(JSON.stringify(messages[0])), null);
});

test("a saved page comes with what the app shows, for the shell's picture of it", () => {
  const view = {
    key: '["@alice:example.org","!a"]',
    whole: true,
    shown: true,
    look: "1x2y3z",
    chromeTop: 700.5,
    background: "#fff",
  };
  const message = { type: "zami", event: "launchPage", page: "{}", view };
  assert.deepEqual(read(message), message);
  // An app without a tab bar has no chrome to keep.
  assert.deepEqual(read({ ...message, view: { ...view, chromeTop: null } }), {
    ...message,
    view: { ...view, chromeTop: null },
  });
  // What isn't a view is left out, and no page has none.
  const { view: _, ...bare } = message;
  assert.deepEqual(read({ ...message, view: { key: 1 } }), bare);
  assert.deepEqual(read({ ...message, page: null }), {
    ...bare,
    page: null,
  });
  // The page stays and what's over it changes: a dialog went.
  const later = { type: "zami", event: "launchView", view: { ...view, shown: false } };
  assert.deepEqual(read(later), later);
  assert.equal(read({ type: "zami", event: "launchView" }), null);
});
