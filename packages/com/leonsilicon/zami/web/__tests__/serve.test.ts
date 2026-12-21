// The dev server: what it answers, and that no request takes it down.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, test } from "vite-plus/test";
import { fileFor, serveWeb } from "#serve";

const temp = mkdtempSync(join(tmpdir(), "zami-serve-"));
const root = join(temp, "app");
let server: Server;
let port: number;

beforeAll(async () => {
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(temp, "app-secrets"));
  writeFileSync(join(temp, "app-secrets/key"), "secret");
  writeFileSync(join(root, "index.html"), "the app");
  writeFileSync(join(root, "docs/index.html"), "the docs");
  writeFileSync(join(root, "a b.js"), "script");
  server = await serveWeb(root, 0);
  ({ port } = server.address() as AddressInfo);
});
afterAll(() => {
  server.close();
  rmSync(temp, { recursive: true, force: true });
});

/** The answer to a request line as it is: `fetch` would tidy its path first. */
function request(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => {
      socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    });
    socket.on("data", (chunk) => (answer += chunk.toString()));
    socket.on("end", () => resolve(answer));
    socket.on("error", reject);
  });
}

test("files, directories' pages, and the app for everything else", async () => {
  assert.match(await request("/a%20b.js?v=1"), /text\/javascript[\s\S]*script/);
  assert.match(await request("/docs"), /the docs/);
  assert.match(await request("/room/!a:example.org"), /the app/);
  assert.match(await request("//"), /the app/);
});

test("nothing outside the app, even beside it under a name that starts the same", async () => {
  for (const path of [
    "/../app-secrets/key",
    "/%2e%2e/app-secrets/key",
    "/..%2fapp-secrets%2fkey",
  ]) {
    assert.doesNotMatch(await request(path), /secret\b/, path);
  }
  assert.equal(fileFor(root, "/../app-secrets/key"), join(root, "index.html"));
});

test("a path that can't be read is refused, and the server goes on", async () => {
  assert.match(await request("/%E0%A4%A"), /^HTTP\/1\.1 400/);
  assert.match(await request("/%00"), /^HTTP\/1\.1 400/);
  assert.match(await request("/"), /the app/);
});
