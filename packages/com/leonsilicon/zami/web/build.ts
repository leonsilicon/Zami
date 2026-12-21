// Zam's web app, built from upstream Zam's tree (repos/com/github/az4521/Zam) with Zam's
// own dependencies (its package-lock.json) and its own Vite config, plus Zami's codemods for
// it (@-/com.leonsilicon.zami.configs.patches). The Zami app shows it in a WebView
// (@-/com.leonsilicon.zami.shell).
//
// The tree is exported, as git's index has it, to a cache directory outside the repository
// and outside any node_modules, where the codemods change it: the tree in the repository
// stays exactly upstream's. (Node won't run TypeScript from under node_modules, which Zam's
// build scripts import, and Vite treats such paths as dependencies.) Each step reruns only
// when its inputs change, and one build at a time has the cache.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative } from "node:path";
import { promisify } from "node:util";
import {
  applySourceCodemods,
  codemodsHash,
  sourceCodemods,
} from "@-/com.leonsilicon.zami.configs.patches";
// Flatcap resolves names to case-sensitive paths, but npm names use lowercase.
// oxlint-disable-next-line flatcap/no-unresolved-imports
import { readZamBlobs, zamTree, type TreeEntry } from "@-/com.github.az4521.zam";
import { repoRoot, ZAM_PATH } from "@-/com.leonsilicon.zami.paths";
import { withLock } from "#lock";

export { zamTree };

/** The directory the native apps copy into their bundles, inside the output directory. */
export const WEB_DIR_NAME = "zami-web";

/**
 * Bump to rebuild every cached web build: anything here that changes what a build contains
 * without changing its inputs.
 */
const BUILD_FORMAT = 3;
const VITE_CONFIG_FILENAME = "vite.webview.config.ts";

/** `zam.zami` (@-/com.leonsilicon.zami.plugins), whose Vite plugin the build adds. */
const PLUGINS_DIR = join(import.meta.dirname, "../plugins");

/** Zam's own Vite config, plus what builds `zam.zami` into the app. */
function viteConfig(): string {
  return `// Written by @-/com.leonsilicon.zami.web: Zam's Vite config, plus zam.zami.
import { defineConfig, mergeConfig } from "vite";
import zam from "./vite.config.ts";
import { zamiPluginsVite } from ${JSON.stringify(join(PLUGINS_DIR, "vite-plugin.ts"))};

export default defineConfig(async (env) =>
  mergeConfig(typeof zam === "function" ? await zam(env) : zam, { plugins: [zamiPluginsVite()] }),
);
`;
}

/** The files of a directory (not its tests or node_modules), for what a build depends on. */
function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "__tests__") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    else files.push(path);
  }
  return files.toSorted();
}

/**
 * The most chunks a build may have. `zam.zami` groups the modules the app loads as it starts
 * into a few (chunks.ts in @-/com.leonsilicon.zami.plugins); ungrouped, each of some 900
 * modules is a chunk of its own, and a launch loads most of them, a request each.
 */
const MAX_CHUNKS = 250;

/** Fails a build whose startup modules weren't grouped: it would start many times slower. */
function checkChunks(buildDir: string): void {
  const chunks = join(buildDir, "_app/immutable/chunks");
  const count = existsSync(chunks) ? readdirSync(chunks).length : 0;
  if (count === 0 || count > MAX_CHUNKS) {
    throw new Error(
      `The web app was built into ${count} chunks (${chunks}), not the few its startup modules ` +
        `are grouped into. SvelteKit or the bundler changed how they name entries or pass ` +
        `the module graph: update chunks.ts in @-/com.leonsilicon.zami.plugins.`,
    );
  }
}

/** Where the homeserver sends this device's pushes: Zami's own gateway. */
export const DEFAULT_PUSH_GATEWAY_URL = "https://zami-push.leonsilicon.com/_matrix/push/v1/notify";

export function cacheDir(): string {
  return (
    process.env.ZAMI_WEB_CACHE ??
    (process.platform === "darwin"
      ? join(homedir(), "Library/Caches/zami/web")
      : join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "zami/web"))
  );
}

/** Where `buildWeb` puts the app by default: the directory the native projects read. */
export function defaultOutDir(root: string): string {
  return join(root, "apps/zami/.build/web");
}

/** Zam's files that differ from the index in the working tree (they aren't built). */
function unstagedZamChanges(root: string): string[] {
  return execFileSync("git", ["diff", "--name-only", "--", ZAM_PATH], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
}

/** What the last export wrote: each file's mode and blob, and whether a codemod changed it. */
const MANIFEST = ".zami-web-export.json";

/**
 * Brings `dir` to exactly the files of `entries`: writes what changed since the last export,
 * and every one of `rewrite` (the files codemods change), and deletes what's gone. Leaves
 * node_modules and build output alone.
 *
 * A file that was in the last export's `rewrite` isn't upstream's any more, so it's written
 * again too. An export that doesn't finish leaves no manifest: the next one writes it all.
 */
export function exportTree(
  root: string,
  entries: TreeEntry[],
  dir: string,
  rewrite: ReadonlySet<string> = new Set(),
): number {
  mkdirSync(dir, { recursive: true });
  const manifestPath = join(dir, MANIFEST);
  const previous = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, string>)
    : {};
  const next: Record<string, string> = {};
  const changed: TreeEntry[] = [];
  for (const entry of entries) {
    const key = `${entry.mode}:${entry.sha}${rewrite.has(entry.path) ? ":patched" : ""}`;
    next[entry.path] = key;
    if (
      previous[entry.path] !== key ||
      rewrite.has(entry.path) ||
      !existsSync(join(dir, entry.path))
    ) {
      changed.push(entry);
    }
  }
  rmSync(manifestPath, { force: true });
  for (const path of Object.keys(previous)) {
    if (!Object.hasOwn(next, path)) rmSync(join(dir, path), { force: true });
  }
  const blobs = readZamBlobs(
    root,
    changed.map((entry) => entry.sha),
  );
  for (const entry of changed) {
    const target = join(dir, entry.path);
    mkdirSync(dirname(target), { recursive: true });
    const content = blobs.get(entry.sha);
    if (content === undefined) throw new Error(`git cat-file: no blob for ${entry.path}`);
    if (existsSync(target) || isDanglingLink(target)) rmSync(target, { force: true });
    if (entry.mode === "120000") symlinkSync(content.toString("utf8"), target);
    else writeFileSync(target, content, { mode: entry.mode === "100755" ? 0o755 : 0o644 });
  }
  writeFileSync(manifestPath, JSON.stringify(next));
  return changed.length;
}

function isDanglingLink(path: string): boolean {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

function hash(...parts: (string | Buffer)[]): string {
  const sha = createHash("sha256");
  for (const part of parts) sha.update(part).update("\0");
  return sha.digest("hex").slice(0, 16);
}

async function run(
  command: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  log: (line: string) => void,
): Promise<void> {
  log(`$ ${command} ${args.join(" ")}`);
  try {
    await promisify(execFile)(command, args, { cwd, env, maxBuffer: 256 * 1024 * 1024 });
  } catch (error) {
    const { stdout = "", stderr, message } = error as Error & { stdout?: string; stderr?: string };
    const output = `${stdout}\n${stderr || message}`.trim().split("\n").slice(-60).join("\n");
    throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${output}`, { cause: error });
  }
}

/** The build-time settings (Vite's `VITE_*`), from Zami's environment. */
export function buildEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const settings: Record<string, string> = {
    VITE_PUSH_GATEWAY_URL: env.EXPO_PUBLIC_PUSH_GATEWAY_URL || DEFAULT_PUSH_GATEWAY_URL,
  };
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith("VITE_") && value !== undefined) settings[name] = value;
  }
  return settings;
}

export interface BuildWebOptions {
  /** The repository; defaults to the one around the working directory. */
  root?: string;
  /** Where to put the app (in `<outDir>/zami-web`); defaults to apps/zami/.build/web. */
  outDir?: string;
  /** Rebuild even if nothing changed. */
  force?: boolean;
  /** App Store assets with an isolated synthetic Matrix session for simulator capture. */
  screenshots?: boolean;
  log?: (line: string) => void;
}

export interface BuildWebResult {
  /** The directory holding the app (`index.html`, `_app/`, …). */
  dir: string;
  /** Changes whenever the app does: the native projects' build phases compare it. */
  version: string;
  built: boolean;
}

const BUILT_MARKER = ".zami-web-build";

/** How many builds the cache keeps: the debug app's, the App Store one's and a spare. */
const KEPT_BUILDS = 3;

/** Whether `dir` holds the build `version`, whole (its marker is written last). */
function holdsBuild(dir: string, version: string): boolean {
  const marker = join(dir, BUILT_MARKER);
  return existsSync(marker) && readFileSync(marker, "utf8").trim() === version;
}

/** Deletes the builds that were used the longest ago, past the ones that are kept. */
export function pruneBuilds(dir: string, kept = KEPT_BUILDS): void {
  const builds = readdirSync(dir)
    .map((name) => join(dir, name))
    .map((path) => ({ path, used: statSync(path).mtimeMs }))
    .toSorted((a, b) => b.used - a.used);
  for (const { path } of builds.slice(kept)) rmSync(path, { recursive: true, force: true });
}

/** Builds Zam's web app (each step only when its inputs changed) and copies it to `outDir`. */
export async function buildWeb(options: BuildWebOptions = {}): Promise<BuildWebResult> {
  const root = options.root ?? repoRoot();
  const log = options.log ?? ((line: string) => console.error(line));
  const outDir = options.outDir ?? defaultOutDir(root);
  const target = join(outDir, WEB_DIR_NAME);
  const entries = zamTree(root);
  const unstaged = unstagedZamChanges(root);
  if (unstaged.length > 0) {
    log(
      `warning: building ${ZAM_PATH} as git's index has it; ${unstaged.length} file(s) differ in ` +
        `the working tree (Zam stays as upstream has it: change it with a codemod).`,
    );
  }
  const codemods = sourceCodemods(ZAM_PATH);
  const { version: appVersion } = JSON.parse(
    readFileSync(join(root, "apps/zami/package.json"), "utf8"),
  ) as {
    version: string;
  };
  const settings = buildEnv();
  settings.VITE_ZAMI_VERSION = appVersion;
  settings.VITE_ZAMI_SCREENSHOTS = options.screenshots ? "true" : "false";
  if (options.screenshots) settings.VITE_ZAMI_APP_STORE = "true";
  const config = viteConfig();
  const version = hash(
    String(BUILD_FORMAT),
    JSON.stringify(settings),
    codemodsHash(codemods),
    VITE_CONFIG_FILENAME,
    config,
    ...sourceFiles(PLUGINS_DIR).map(
      (file) => `${relative(PLUGINS_DIR, file)}:${hash(readFileSync(file))}`,
    ),
    ...entries.map((entry) => `${entry.path}:${entry.mode}:${entry.sha}`),
  );

  if (!options.force && holdsBuild(target, version)) return { dir: target, version, built: false };

  await withLock(
    join(cacheDir(), "lock"),
    async () => {
      const builds = join(cacheDir(), "builds");
      const build = join(builds, version);
      if (options.force || !holdsBuild(build, version)) {
        const src = join(cacheDir(), "src");
        await buildIn(src);
        rmSync(build, { recursive: true, force: true });
        mkdirSync(builds, { recursive: true });
        renameSync(join(src, "build"), build);
      }
      const now = new Date();
      utimesSync(build, now, now);
      pruneBuilds(builds);

      rmSync(target, { recursive: true, force: true });
      mkdirSync(outDir, { recursive: true });
      // (The marker comes last: a copy that's cut short isn't taken for a whole one.)
      const marker = join(build, BUILT_MARKER);
      cpSync(build, target, {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        filter: (from) => from !== marker,
      });
      cpSync(marker, join(target, BUILT_MARKER));
    },
    () => log("Waiting for another build of the web app to finish"),
  );
  log(`Zam's web app is in ${target}`);
  return { dir: target, version, built: true };

  /** Builds the app in `src`, the cache's copy of Zam's tree, as its `build`. */
  async function buildIn(src: string): Promise<void> {
    const patched = new Set(
      codemods.flatMap((codemod) => codemod.config.bundles.map((bundle) => bundle.path)),
    );
    const changed = exportTree(root, entries, src, patched);
    log(`Exported upstream Zam to ${src} (${changed} files written)`);
    if (codemods.length > 0) {
      await applySourceCodemods(ZAM_PATH, src);
      log(`Applied Zami's codemods to it: ${codemods.map((codemod) => codemod.name).join(", ")}`);
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...settings,
      ELECTRON_SKIP_BINARY_DOWNLOAD: "1",
      CI: "1",
      NODE_ENV: "production",
    };
    const lockHash = hash(
      readFileSync(join(src, "package.json")),
      readFileSync(join(src, "package-lock.json")),
    );
    const installedMarker = join(src, "node_modules/.zami-web");
    if (!existsSync(installedMarker) || readFileSync(installedMarker, "utf8") !== lockHash) {
      log("Installing Zam's dependencies (npm ci)");
      // npm ci's devDependencies are the build's: NODE_ENV=production would leave them out.
      await run(
        "npm",
        ["ci", "--no-audit", "--no-fund", "--loglevel=error", "--include=dev"],
        src,
        { ...env, NODE_ENV: "development" },
        log,
      );
      writeFileSync(installedMarker, lockHash);
    }

    log("Building Zam's web app (vite build)");
    const output = join(src, "build");
    rmSync(output, { recursive: true, force: true });
    writeFileSync(join(src, VITE_CONFIG_FILENAME), config);
    await run(
      process.execPath,
      ["node_modules/vite/bin/vite.js", "build", "--config", VITE_CONFIG_FILENAME],
      src,
      env,
      log,
    );
    // The other steps of Zam's `build` script are for other platforms (the emoji images in
    // one file for the desktop app, Android's push decryption) or need a service worker,
    // which WKWebView doesn't run for an app's own scheme.
    checkChunks(output);
    cpSync(join(src, "LICENSE"), join(output, "LICENSE.txt"));
    cpSync(join(src, "THIRD_PARTY_NOTICES.md"), join(output, "THIRD_PARTY_NOTICES.txt"));
    if (settings.VITE_ZAMI_APP_STORE === "true") {
      for (const directory of ["flash-sandbox", "ruffle"]) {
        rmSync(join(output, directory), { recursive: true, force: true });
      }
    }
    writeFileSync(join(output, BUILT_MARKER), version);
  }
}
