// The bootstrap in a page's place, against the real @capacitor/core, talking to the Bridge
// the way react-native-webview carries their messages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInContext, createContext, type Context } from "node:vm";
import { test } from "vite-plus/test";
import { bootstrapScript } from "#bootstrap";
import { Bridge, PluginError, resultScript, type PluginEvents, type ShellPlugin } from "#bridge";
import { PageReceiver, type PageHandlers } from "#page-receiver";
import { parsePageMessage, type PageEnvelope } from "#protocol";

const ORIGIN = "zami://localhost";
const noop = () => {};
const HANDLERS: PageHandlers = {
  documentChanged: noop,
  theme: noop,
  bottomInset: noop,
  roomInView: noop,
  debug: noop,
  launchPage: noop,
  launchView: noop,
  launchDrawn: noop,
  launchUndrawn: noop,
};

const capacitorCore = readFileSync(
  createRequire(import.meta.url).resolve("@capacitor/core/dist/index.cjs.js"),
  "utf8",
);

/** The shell's side of the messages, which outlives the pages it talks to. */
class Host {
  /** The page the web view shows, which the bridge's scripts run in. */
  context: Context | null = null;
  readonly bridge: Bridge;
  readonly receiver: PageReceiver;
  constructor(plugins: ShellPlugin[], handlers: Partial<PageHandlers> = {}) {
    this.bridge = new Bridge(plugins, (result) => {
      if (this.context) runInContext(resultScript(result), this.context);
    });
    this.receiver = new PageReceiver({
      origin: ORIGIN,
      bridge: this.bridge,
      handlers: { ...HANDLERS, ...handlers },
    });
  }
}

interface Page {
  context: Context;
  host: Host;
  bridge: Bridge;
  /** Runs page code, with Capacitor's `registerPlugin` in scope. */
  run<T>(code: string): Promise<T>;
  /** Lets every message cross both ways. */
  settle(): Promise<void>;
  posted: string[];
}

function loadPage(from: ShellPlugin[] | Host, platform = "ios"): Page {
  const host = Array.isArray(from) ? new Host(from) : from;
  const { bridge } = host;
  const posted: string[] = [];
  const queue: string[] = [];
  const window: Record<string, unknown> = {
    console,
    setTimeout,
    Promise,
    JSON,
    Error,
    ReactNativeWebView: { postMessage: (json: string) => (posted.push(json), queue.push(json)) },
    document: { readyState: "loading", addEventListener: () => {} },
  };
  window.window = window;
  window.globalThis = window;
  const context = createContext(window);
  host.context = context;
  runInContext(
    bootstrapScript({ platform, appId: "com.leonsilicon.zami", headers: bridge.headers }),
    context,
  );
  // @capacitor/core reads window.Capacitor and window.CapacitorCustomPlatform as it loads.
  const exports: Record<string, unknown> = {};
  window.module = { exports };
  window.exports = exports;
  runInContext(capacitorCore, context);
  window.capacitor = exports;

  async function settle(): Promise<void> {
    for (let round = 0; round < 20; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      while (queue.length > 0) host.receiver.receive(queue.shift()!, `${ORIGIN}/`);
    }
  }
  return {
    context,
    host,
    bridge,
    posted,
    settle,
    async run<T>(code: string): Promise<T> {
      const result = runInContext(
        `(async () => { const { Capacitor, registerPlugin } = capacitor; ${code} })()`,
        context,
      ) as Promise<unknown>;
      await settle();
      // A copy in this realm: the page's arrays and objects have its prototypes.
      const value = await result;
      return (value === undefined ? undefined : JSON.parse(JSON.stringify(value))) as T;
    },
  };
}

test("Capacitor sees a native platform with the shell's plugins", async () => {
  const page = loadPage([{ name: "Preferences", methods: { get: () => ({ value: "x" }) } }]);
  assert.equal(await page.run("return Capacitor.getPlatform();"), "ios");
  assert.equal(await page.run("return Capacitor.isNativePlatform();"), true);
  assert.equal(await page.run('return Capacitor.isPluginAvailable("Preferences");'), true);
  assert.equal(await page.run('return Capacitor.isPluginAvailable("UnifiedPush");'), false);
});

test("a call reaches its plugin and resolves with what it returns", async () => {
  const seen: unknown[] = [];
  const page = loadPage([
    {
      name: "Preferences",
      methods: {
        get: async (options) => {
          seen.push(options);
          return { value: `value of ${String(options.key)}` };
        },
      },
    },
  ]);
  const result = await page.run<{ value: string }>(
    'const Preferences = registerPlugin("Preferences"); return Preferences.get({ key: "a" });',
  );
  assert.deepEqual(result, { value: "value of a" });
  assert.deepEqual(seen, [{ key: "a" }]);
});

test("a failed call rejects with the plugin's message and code", async () => {
  const page = loadPage([
    {
      name: "Browser",
      methods: {
        open: () => {
          throw new PluginError("Must provide a URL to open", "BAD_URL");
        },
      },
    },
  ]);
  const error = await page.run<{ message: string; code: string }>(
    'try { await registerPlugin("Browser").open({}); } catch (e) { return { message: e.message, code: e.code }; }',
  );
  assert.deepEqual(error, { message: "Must provide a URL to open", code: "BAD_URL" });
});

test("a method the plugin lacks rejects as unimplemented", async () => {
  const page = loadPage([{ name: "App", methods: {} }]);
  const code = await page.run<string>(
    'try { await registerPlugin("App").getInfo(); } catch (e) { return e.code; }',
  );
  assert.equal(code, "UNIMPLEMENTED");
});

test("listeners get events until removed, and a retained event waits for the first", async () => {
  let events: PluginEvents | undefined;
  const page = loadPage([
    {
      name: "App",
      methods: {},
      start(pluginEvents) {
        events = pluginEvents;
        return () => {};
      },
    },
  ]);
  const stop = page.bridge.start();
  events!.emit("appUrlOpen", { url: "moe.crafty.matrix://launch" }, { retain: true });
  events!.emit("pause"); // nobody listens, and it isn't kept

  await page.run(`
    globalThis.urls = [];
    globalThis.handle = await registerPlugin("App").addListener("appUrlOpen", (e) => urls.push(e.url));
  `);
  assert.deepEqual(await page.run("return urls;"), ["moe.crafty.matrix://launch"]);

  events!.emit("appUrlOpen", { url: "moe.crafty.matrix://callback" });
  await page.settle();
  assert.deepEqual(await page.run("return urls;"), [
    "moe.crafty.matrix://launch",
    "moe.crafty.matrix://callback",
  ]);
  assert.equal(page.bridge.listenerCount("App", "appUrlOpen"), 1);

  await page.run("await handle.remove();");
  assert.equal(page.bridge.listenerCount("App", "appUrlOpen"), 0);
  events!.emit("appUrlOpen", { url: "moe.crafty.matrix://late" });
  await page.settle();
  assert.equal((await page.run<string[]>("return urls;")).length, 2);
  stop();
});

/** The number of callbacks the page keeps, seen through what its `fromNative` would find. */
const LISTEN = `
  globalThis.heard = [];
  globalThis.App = registerPlugin("App");
  globalThis.handle = await App.addListener("backButton", (event) => heard.push(event));
`;

test("a new document ends the last one's listeners", async () => {
  const host = new Host([{ name: "App", methods: {} }]);
  const old = loadPage(host);
  await old.run(LISTEN);
  assert.equal(host.bridge.listenerCount("App", "backButton"), 1);
  const next = loadPage(host);
  await next.run('await registerPlugin("App").addListener("pause", () => {});');
  assert.equal(host.bridge.listenerCount("App", "backButton"), 0);
  assert.equal(host.bridge.listenerCount("App", "pause"), 1);
});

test("an answer to a document that's gone never reaches the next one", async () => {
  const answers: ((value: unknown) => void)[] = [];
  const host = new Host([
    {
      name: "Preferences",
      methods: { get: () => new Promise((resolve) => answers.push(resolve)) },
    },
  ]);
  const ask = (name: string) => `
    globalThis.answer = "none yet";
    void registerPlugin("Preferences").get({ key: ${JSON.stringify(name)} }).then((value) => {
      globalThis.answer = value.value;
    });
  `;
  const old = loadPage(host);
  await old.run(ask("old"));
  const next = loadPage(host);
  await next.run(ask("new"));
  assert.equal(answers.length, 2);
  // Each is its document's first call: only the document tells them apart.
  answers[0]!({ value: "the old page's" });
  await next.settle();
  assert.equal(await next.run("return answer;"), "none yet");
  answers[1]!({ value: "the new page's" });
  await next.settle();
  assert.equal(await next.run("return answer;"), "the new page's");
});

test("a late message of a document that has ended is dropped", async () => {
  const host = new Host([{ name: "App", methods: {} }]);
  const old = loadPage(host);
  await old.run(LISTEN);
  const late = old.posted.at(-1)!;
  const next = loadPage(host);
  await next.run(LISTEN);
  host.receiver.receive(late, `${ORIGIN}/`);
  await next.settle();
  assert.equal(host.bridge.listenerCount("App", "backButton"), 1);
  host.bridge.emit("App", "backButton", { canGoBack: true });
  assert.deepEqual(await next.run("return heard;"), [{ canGoBack: true }]);
});

test("while there's no document, an event that can wait does", async () => {
  const host = new Host([{ name: "App", methods: {} }]);
  const old = loadPage(host);
  await old.run(LISTEN);
  // (The web view's process has gone.)
  host.receiver.end();
  host.bridge.emit("App", "backButton", "tap", { retain: true });
  const next = loadPage(host);
  await next.run(LISTEN);
  assert.deepEqual(await next.run("return heard;"), ["tap"]);
});

test("only the app's own pages are heard", async () => {
  const calls: unknown[] = [];
  const pages: unknown[] = [];
  const host = new Host(
    [{ name: "Preferences", methods: { clear: () => void calls.push("clear") } }],
    { launchPage: ({ page }) => pages.push(page) },
  );
  const envelope = (message: object): string =>
    JSON.stringify({ document: "forged", message } satisfies { document: string; message: object });
  const messages = [
    envelope({
      type: "capacitor",
      callbackId: "1",
      pluginId: "Preferences",
      methodName: "clear",
      options: {},
    }),
    envelope({ type: "zami", event: "launchPage", page: '{"html":"<b>not the app</b>"}' }),
  ];
  for (const url of ["https://widget.example/", "null", "", "about:srcdoc", "zami://other/"]) {
    for (const message of messages) host.receiver.receive(message, url);
  }
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([calls, pages], [[], []]);
  for (const message of messages) host.receiver.receive(message, "zami://localhost/app?x=1");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual([calls.length, pages.length], [1, 1]);
});

test("a listener that's removed leaves nothing behind in the page", async () => {
  const page = loadPage([{ name: "App", methods: {} }]);
  await page.run(LISTEN);
  const add = parsePageMessage(page.posted.at(-1)!) as PageEnvelope & {
    message: { callbackId: string };
  };
  // What a late event for it would do.
  const deliver = () =>
    runInContext(
      resultScript({
        callbackId: add.message.callbackId,
        pluginId: "App",
        methodName: "addListener",
        success: true,
        save: true,
        data: "event",
      }),
      page.context,
    );
  deliver();
  await page.run("await handle.remove();");
  deliver();
  assert.deepEqual(await page.run("return heard;"), ["event"]);

  await page.run(LISTEN);
  await page.run("await App.removeAllListeners();");
  page.bridge.emit("App", "backButton", "late");
  assert.deepEqual(await page.run("return heard;"), []);
});

test("a method's name is only ever one the plugin has", async () => {
  const page = loadPage([{ name: "App", methods: {} }]);
  for (const method of ["constructor", "toString", "hasOwnProperty"]) {
    const code = await page.run<string>(
      `try { await Capacitor.nativePromise("App", "${method}", {}); } catch (e) { return e.code; }`,
    );
    assert.equal(code, "UNIMPLEMENTED", method);
  }
});

test("a page the app embeds has no bridge, even one of the app's own", () => {
  const window: Record<string, unknown> = { document: { readyState: "loading" } };
  window.window = window;
  window.parent = {};
  runInContext(
    bootstrapScript({ platform: "ios", appId: null, headers: [] }),
    createContext(window),
  );
  assert.equal(window.Capacitor, undefined);
  assert.equal(window.__zamiShell, undefined);
});
