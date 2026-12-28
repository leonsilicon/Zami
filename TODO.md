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
- After the low-risk cuts: compile Android (`ZamiLaunchSnapshot.kt`, `ZamiShellModule.kt`), check a
  launch still opens on its picture, tap a server in the Servers tab (it now opens Home every
  time), sign in through the browser, press Android's back button, run `vpx _maestro` without
  `--device`, and `vpx cf deploy --dry-run` for the push gateway (it no longer sets `nodejs_compat`)
- `vp check` reports "Cannot find name 'node:assert/strict'" in
  `shell/__tests__/native-plugins.test.ts`; it did before these branches too
- The medium-risk cuts (branch `slop-medium-risk`), on a phone with new native builds:
  - update over a signed-in install: still signed in, declined invites still hidden
  - cold launch on both platforms; a launch with a large account (room list, badges, scrolling)
  - in Notifications, tap a thread reply (encrypted, unencrypted, the room already open, offline)
    and an ordinary message
  - push with the app open, in the background and closed: alert, sound, badge, and the tap; turn
    push on while offline, then reconnect
  - iOS Release build: no website link at sign-in or in About, no update button
  - turn an early-loading plugin off and on; restart with one that fails to start
  - the push gateway now takes only `body`, `sound` and `mutableContent` from the app: push to
    both platforms after it is deployed
