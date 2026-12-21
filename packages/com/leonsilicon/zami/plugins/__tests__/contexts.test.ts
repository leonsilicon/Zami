// `zam.zami.web.open`: what waits for a page hears of it when the page closes first.
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { openWebContext } from "#contexts";

/** The page's side of a context, which answers what it's asked to run. */
function answer(frame: { contentWindow: FakeWindow }, token: string): void {
  dispatchEvent(
    Object.assign(new Event("message"), {
      data: { zamiContext: token, hello: true },
      source: frame.contentWindow,
    }),
  );
  const port = frame.contentWindow.port!;
  port.onmessage = ({ data }: MessageEvent<{ run?: number; source?: string }>) => {
    if (data.run !== undefined) port.postMessage({ result: data.run, value: data.source });
  };
  port.postMessage({ ready: true });
}

class FakeWindow {
  port: MessagePort | null = null;
  postMessage(_message: unknown, _origin: string, [port]: MessagePort[]): void {
    this.port = port ?? null;
  }
}

beforeEach(() => {
  const target = new EventTarget();
  vi.stubGlobal("addEventListener", target.addEventListener.bind(target));
  vi.stubGlobal("removeEventListener", target.removeEventListener.bind(target));
  vi.stubGlobal("dispatchEvent", target.dispatchEvent.bind(target));
  vi.stubGlobal("document", {
    body: { append() {} },
    createElement: () => ({
      style: {},
      contentWindow: new FakeWindow(),
      setAttribute() {},
      remove() {},
    }),
  });
  vi.spyOn(crypto, "randomUUID").mockReturnValue("0-0-0-0-0");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("a page that closes before it has loaded rejects what waits for it", async () => {
  const context = openWebContext({ script: "return 1" });
  const ran = context.run("return 2");
  context.post("hello");
  context.dispose();
  await expect(context.ready).rejects.toThrow("closed");
  await expect(ran).rejects.toThrow("closed");
  await expect(context.run("return 3")).rejects.toThrow("closed");
  expect(context.closed).toBe(true);
});

test("a page runs what it's given once it has loaded", async () => {
  const context = openWebContext();
  answer(context.frame as unknown as { contentWindow: FakeWindow }, "0-0-0-0-0");
  await context.ready;
  expect(await context.run("return 4")).toBe("return 4");
  // (A function can't be sent to the page: the call fails, and nothing waits for an answer.)
  await expect(context.run("return 5", () => {})).rejects.toThrow();
  context.dispose();
});
