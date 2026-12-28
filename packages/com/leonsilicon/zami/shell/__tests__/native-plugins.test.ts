// The plugins whose state outlives one call: the sign-in browser's sessions, the push token
// Zam waits for, and what the app was launched with. (Stand-ins for the native modules.)
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import type { PluginEvents, ShellPlugin } from "#bridge";

interface Session {
  url: string;
  end(result: { type: string; url?: string }): void;
}
const sessions: Session[] = [];
const push = {
  failures: 0,
  deviceTokens: 0,
  expoTokens: 0,
  expoFailures: 0,
  handler: undefined as
    | undefined
    | { handleNotification(notification: unknown): Promise<Record<string, boolean>> },
  tokenListener: undefined as undefined | ((token: { data: string }) => void),
};

const saved: string[][] = [];

vi.mock("#native", () => ({
  ZamiShellNative: {
    saveMedia: async (...file: string[]) => {
      if (file[1] === "cancelled.txt") throw new Error("The file wasn't saved");
      saved.push(file);
    },
  },
}));
vi.mock("react-native", () => ({
  AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
  BackHandler: { addEventListener: () => ({ remove() {} }) },
  Linking: {
    getInitialURL: async () => "zami://launch",
    addEventListener: () => ({ remove() {} }),
  },
  Platform: { OS: "ios" },
}));
vi.mock("expo-application", () => ({}));
vi.mock("expo-constants", () => ({ default: { easConfig: { projectId: "project" } } }));
vi.mock("expo-device", () => ({ isDevice: true }));
vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: (url: string) =>
    new Promise((resolve) => sessions.push({ url, end: resolve })),
  dismissAuthSession: () => sessions.at(-1)?.end({ type: "dismiss" }),
  dismissBrowser: async () => {},
}));
vi.mock("expo-notifications", () => ({
  setNotificationHandler: (handler: typeof push.handler) => (push.handler = handler),
  getDevicePushTokenAsync: async () => {
    push.deviceTokens++;
    if (push.failures > 0) {
      push.failures--;
      throw new Error("offline");
    }
    // The real one reports the token it answers with to the listener too.
    setTimeout(() => push.tokenListener?.({ data: "device-1" }), 0);
    return { type: "ios", data: "device-1" };
  },
  getExpoPushTokenAsync: async ({ devicePushToken }: { devicePushToken: { data: string } }) => {
    push.expoTokens++;
    if (push.expoFailures > 0) {
      push.expoFailures--;
      throw new Error("offline");
    }
    return { data: `ExponentPushToken[${devicePushToken.data}]` };
  },
  addPushTokenListener: (listener: typeof push.tokenListener) => {
    push.tokenListener = listener;
    return { remove: () => (push.tokenListener = undefined) };
  },
  unregisterForNotificationsAsync: async () => {},
}));

const { createAppPlugin } = await import("#app-plugin");
const { createBrowserPlugin } = await import("#browser-plugin");
const { createMediaSaverPlugin } = await import("#media-saver-plugin");
const { createPushNotificationsPlugin } = await import("#push-notifications-plugin");

const context = { document: "page" };

/** The events a plugin emits, from its `start` (or, for one that only sends, without it). */
function eventsOf(plugin: ShellPlugin): { name: string; data: unknown }[] {
  const seen: { name: string; data: unknown }[] = [];
  const events: PluginEvents = {
    emit: (name, data) => void seen.push({ name, data }),
    listenerCount: () => 1,
  };
  plugin.start?.(events);
  return seen;
}

beforeEach(() => {
  vi.useFakeTimers();
  sessions.length = 0;
  Object.assign(push, {
    failures: 0,
    deviceTokens: 0,
    expoTokens: 0,
    expoFailures: 0,
    tokenListener: undefined,
  });
  saved.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

test("a sign-in that replaces another isn't ended by the other's end", async () => {
  const redirects: string[] = [];
  const plugin = createBrowserPlugin({ onRedirect: (url) => redirects.push(url) });
  const seen = eventsOf(plugin);
  await plugin.methods.open!({ url: "https://first.example/" }, context);
  await plugin.methods.open!({ url: "https://second.example/" }, context);
  await vi.advanceTimersByTimeAsync(0);
  assert.deepEqual(
    sessions.map(({ url }) => url),
    ["https://first.example/", "https://second.example/"],
  );
  // The first has ended, and the page wasn't told that its browser had closed.
  assert.deepEqual(seen, []);
  sessions[1]!.end({ type: "success", url: "com.leonsilicon.zami:/callback" });
  await vi.advanceTimersByTimeAsync(0);
  assert.deepEqual(redirects, ["com.leonsilicon.zami:/callback"]);
  assert.deepEqual(
    seen.map(({ name }) => name),
    ["browserFinished"],
  );
});

test("a launch's link is followed by the launch's own page, not by the next one", async () => {
  const { plugin } = createAppPlugin({ canGoBack: () => false });
  const ask = (document: string) => plugin.methods.getLaunchUrl!({}, { document });
  assert.deepEqual(await ask("first"), { url: "zami://launch" });
  assert.deepEqual(await ask("first"), { url: "zami://launch" });
  assert.equal(await ask("second"), undefined);
});

/** The push plugin, without its `start` (which listens to notifications). */
function pushPlugin(roomInView: () => string | null = () => null) {
  return { plugin: createPushNotificationsPlugin({ roomInView }) };
}

test("a push registration that fails is tried again until there's a token", async () => {
  const { plugin } = pushPlugin();
  push.failures = 2;
  void plugin.methods.register!({}, context);
  await vi.advanceTimersByTimeAsync(0);
  assert.deepEqual([push.deviceTokens, push.expoTokens], [1, 0]);
  await vi.advanceTimersByTimeAsync(15_000);
  assert.deepEqual([push.deviceTokens, push.expoTokens], [2, 0]);
  await vi.advanceTimersByTimeAsync(60_000);
  assert.deepEqual([push.deviceTokens, push.expoTokens], [3, 1]);
  await vi.advanceTimersByTimeAsync(3_600_000);
  assert.deepEqual([push.deviceTokens, push.expoTokens], [3, 1]);
});

test("a token that Expo can't exchange is tried again after each wait in turn", async () => {
  const { plugin } = pushPlugin();
  push.expoFailures = 3;
  void plugin.methods.register!({}, context);
  // (Each wait is counted from the try before it.)
  for (const [wait, tries] of [
    [1_000, 1],
    [15_000, 2],
    [60_000, 3],
    [300_000, 4],
    [3_600_000, 4],
  ] as const) {
    await vi.advanceTimersByTimeAsync(wait);
    assert.equal(push.expoTokens, tries);
  }
});

test("a file the page saves keeps its bytes, and a name that stays in its directory", async () => {
  const { save } = createMediaSaverPlugin().methods;
  await save!({ data: "aGk=", filename: " ../a:b.txt ", mimeType: "Text/Plain; x=1" }, context);
  await save!({ data: "aGk=", filename: ".." }, context);
  assert.deepEqual(saved, [
    ["aGk=", ".._a_b.txt", "text/plain"],
    ["aGk=", "file", "application/octet-stream"],
  ]);
  await assert.rejects(async () => save!({ filename: "a.txt" }, context), /data/);
  // Zam says so, instead of that it was saved.
  await assert.rejects(async () => save!({ data: "", filename: "cancelled.txt" }, context));
});

test("unregistering stops the tries, and a token on its way isn't handed over", async () => {
  const { plugin } = pushPlugin();
  push.failures = 1;
  void plugin.methods.register!({}, context);
  await vi.advanceTimersByTimeAsync(0);
  await plugin.methods.unregister!({}, context);
  await vi.advanceTimersByTimeAsync(3_600_000);
  assert.equal(push.deviceTokens, 1);
  assert.equal(push.tokenListener, undefined);
});

test("one device token is exchanged once, however often Zam registers", async () => {
  const { plugin } = pushPlugin();
  void plugin.methods.register!({}, context);
  void plugin.methods.register!({}, context);
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(push.expoTokens, 1);
  push.tokenListener?.({ data: "device-1" });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(push.expoTokens, 1);
  push.tokenListener?.({ data: "device-2" });
  await vi.advanceTimersByTimeAsync(0);
  assert.equal(push.expoTokens, 2);
});

test("a message in the conversation on screen isn't announced over it", async () => {
  let room: string | null = "!open:example.org";
  pushPlugin(() => room);
  const announce = async (roomId: string) => {
    const shown = await push.handler!.handleNotification({
      request: { content: { data: { room_id: roomId } } },
    });
    return shown.shouldShowBanner;
  };
  assert.equal(await announce("!open:example.org"), false);
  assert.equal(await announce("!other:example.org"), true);
  room = null;
  assert.equal(await announce("!open:example.org"), true);
});
