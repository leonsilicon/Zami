// `zam.zami.patch` and the layers under it: how patches compose, come off and fail.
import { expect, test, vi } from "vite-plus/test";
import { addLayer, originalValue } from "#layers";
import { createPatcher } from "#patch";

test("patches come off in any order, and what the app put there since is what's wrapped", () => {
  const target = { greet: () => "one" };
  const first = addLayer(target, "greet", (below) => () => `(${(below as () => string)()})`);
  const second = addLayer(target, "greet", (below) => () => `[${(below as () => string)()}]`);
  expect(target.greet()).toBe("[(one)]");
  first.dispose();
  expect(target.greet()).toBe("[one]");
  second.dispose();
  second.dispose();
  expect(target.greet()).toBe("one");

  target.greet = () => "two";
  expect((originalValue(target, "greet") as () => string)()).toBe("two");
  const third = addLayer(target, "greet", (below) => () => `(${(below as () => string)()})`);
  expect(target.greet()).toBe("(two)");
  third.dispose();
  expect(target.greet()).toBe("two");
});

test("an inherited method is inherited again", () => {
  class Client {
    send() {
      return "sent";
    }
  }
  const client = new Client();
  const layer = addLayer(client, "send", () => () => "patched");
  expect(client.send()).toBe("patched");
  layer.dispose();
  expect(Object.hasOwn(client, "send")).toBe(false);
  expect(client.send()).toBe("sent");
});

test("a layer that can't be put on isn't left behind", () => {
  const target = { value: 1 };
  const fail = () => {
    throw new Error("no");
  };
  expect(() => addLayer(target, "value", fail)).toThrow("no");
  const layer = addLayer(target, "value", () => 2);
  expect(target.value).toBe(2);
  layer.dispose();
  expect(target.value).toBe(1);
});

test("an `instead` hook that throws is skipped, and the function runs once", () => {
  const report = vi.fn();
  const patcher = createPatcher(report);
  const send = vi.fn((text: string) => `sent ${text}`);
  const target = { send };

  const before = patcher.instead(target, "send", () => {
    throw new Error("before calling it");
  });
  expect(target.send("a")).toBe("sent a");
  before.dispose();

  const after = patcher.instead(target, "send", (args, original) => {
    original(...args);
    throw new Error("after calling it");
  });
  expect(target.send("b")).toBe("sent b");
  after.dispose();

  expect(send).toHaveBeenCalledTimes(2);
  expect(report).toHaveBeenCalledTimes(2);
});

test("the function's own errors reach its caller, and aren't the hook's", () => {
  const report = vi.fn();
  const target = {
    send: () => {
      throw new Error("offline");
    },
  };
  createPatcher(report).instead(target, "send", (args, original) => original(...args));
  expect(() => target.send()).toThrow("offline");
  expect(report).not.toHaveBeenCalled();
});
