# Owed checks

The Mac was overloaded when these changes were written (2026-12-28), so nothing below has
run on them yet. Remove a line once it passes.

- `vp check`, `vp run typecheck`, `vp run test` (new: `outbox.test.ts`, and the push and save
  tests in `native-plugins.test.ts`)
- `vpx _patches check`, `vpx _web build`, `vp run bundle`
- iOS and Android builds: `ZamiMediaSaver.swift` and `ZamiMediaSaver.kt` are new native code
- On a device: scroll a long room list in Paper; save an image, a file and exported keys (and
  cancel the iOS sheet); turn on push; let a session expire with a message queued, then sign
  in as someone else
