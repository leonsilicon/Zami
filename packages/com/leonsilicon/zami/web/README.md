# @-/com.leonsilicon.zami.web

`_web` builds upstream Zam's web app for the Zami app, which shows it in a WebView
(`@-/com.leonsilicon.zami.shell`). Run it from anywhere in the repository:

```sh
vpx _web build [--force]   # build it into apps/zami/.build/web/zami-web
vpx _web serve [--port n]  # build it and serve it on localhost (4173), for a debug build
                           # started with EXPO_PUBLIC_ZAMI_WEB_URL=http://localhost:4173
vpx _web path              # where the built app is
```

The native builds run `_web build` themselves (the shell's config plugin), so it rarely
needs running by hand.

1. It reads the pinned Zam submodule through `@-/com.github.az4521.zam` and exports it
   to a cache directory (`~/Library/Caches/zami/web/src`), writing only changed files. The
   cache is outside the repository and any node_modules: Node won't run TypeScript from
   under node_modules, which Zam's build scripts import.
2. It applies Zami's codemods for Zam (`@-/com.leonsilicon.zami.configs.patches`) to that
   copy.
3. It installs Zam's dependencies from Zam's own lockfile (`npm ci`), when the lockfile
   changed.
4. It builds with Zam's own Vite config (`vite build`). The other steps of Zam's `build`
   script are for other platforms.
5. It checks that the modules the app loads as it starts were built into a few chunks
   (`chunks.ts` in `@-/com.leonsilicon.zami.plugins`), and fails if they weren't: a launch
   would load hundreds of files.

A build is cached by Zam's files, the codemods and the settings, so an unchanged build is
instant. The cache keeps the last three builds, so going between a debug build, an App
Store one and another checkout doesn't build again, and one build at a time has it: another
one waits (`lock.ts`).

Zam's build-time settings (`VITE_*`) come from the environment. `VITE_PUSH_GATEWAY_URL` is
`EXPO_PUBLIC_PUSH_GATEWAY_URL`, or Zami's own gateway (`zami-push.leonsilicon.com`).
