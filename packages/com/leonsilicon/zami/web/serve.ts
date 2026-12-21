// A static server for the built web app, for debug builds of the Zami app that load it
// from this machine instead of their bundle (EXPO_PUBLIC_ZAMI_WEB_URL): no native rebuild
// to try a new build. Paths that aren't files get index.html, as SvelteKit's static
// adapter expects (`fallback: "index.html"`).
import { createReadStream, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { pipeline } from "node:stream";

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
};

export function contentType(path: string): string {
  return CONTENT_TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/** The file for a request's path in `root`; null for a path that isn't one. */
export function fileFor(root: string, path: string): string | null {
  let relative: string;
  try {
    relative = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (relative.includes("\0")) return null;
  const file = join(root, relative);
  const inside = file === root || file === root + sep || file.startsWith(root + sep);
  const candidates = inside ? [file, join(file, "index.html")] : [];
  return candidates.find(isFile) ?? join(root, "index.html");
}

/** Serves `dir` on `host:port` until the returned server is closed. */
export function serveWeb(dir: string, port: number, host = "127.0.0.1"): Promise<Server> {
  const root = resolve(dir);
  const server = createServer((request, response) => {
    const file = fileFor(root, (request.url ?? "/").replace(/[?#].*$/s, ""));
    if (file === null) {
      response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad request");
      return;
    }
    response.writeHead(200, {
      "Content-Type": contentType(file),
      "Cache-Control": "no-cache",
    });
    if (request.method === "HEAD") {
      response.end();
      return;
    }
    // (A page that goes away mid-file, or a file a new build replaces, ends this answer.)
    pipeline(createReadStream(file), response, () => {});
  });
  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolvePromise(server));
  });
}
