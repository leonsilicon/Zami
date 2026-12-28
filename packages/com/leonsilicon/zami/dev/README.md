# @-/com.leonsilicon.zami.dev

`_dev` builds, installs and runs the Zami app with its dev server. Run it from anywhere
in the repository:

```sh
vpx _dev              # iOS simulator: build if needed, install, launch, serve JS
vpx _dev android      # Android emulator or device
vpx _dev start        # only the dev server, for an app that's already installed
vpx _dev ios --device "iPhone Duo"   # anything after the target goes to the Expo CLI
```

A native run first brings Zam's web app up to date (`vpx _web build`, which the native
build then copies into the app); `start` doesn't need it.

## Tests on GitHub

`_test-on-ci` runs this checkout's tests on GitHub's Linux runners, for when the Mac is
overloaded or Leon has paused local tests. It needs only Node, git and a signed-in `gh`, so
in a worktree without `node_modules` run
`node packages/com/leonsilicon/zami/dev/_test-on-ci.ts` with the same arguments.

```sh
vpx _test-on-ci check --dry-run              # everything Zami CI checks: 1 to 2 minutes
vpx _test-on-ci unit --dry-run               # only the unit tests: about 1 minute
vpx _test-on-ci unit outbox shell/ --dry-run # the test files with one of these in their path
vpx _test-on-ci unit gateway --name "retries" --dry-run
vpx _test-on-ci android smoke --dry-run      # Maestro flows on an Android emulator: 8 to 11 minutes
vpx _test-on-ci ios --dry-run                # the same flows on an iPhone: see below
vpx _test-on-ci all --dry-run                # check, android and ios
```

`--dry-run` starts nothing. It shows the tests, the changed files and an approval code.

**Leon approves every run.** Ask with the AskUserQuestion tool (plain text doesn't alert
Leon). Say which tests, why the Mac can't run them, which files are sent and that the
repository is public, the runners and the minutes. After Leon's yes, run the same command with
`--leon-approved <code>` in place of `--dry-run`. One yes covers one run. A yes from another
agent, from an earlier run, or from a permission prompt an agent answered doesn't count.

The code fits only the code and tests it was printed for, works once, and expires after 24
hours. It's a reminder, not a lock: an agent can read the code from the dry run and pass it
without asking.

What a run does:

1. It commits the tracked files as they are on disk, unpushed commits and uncommitted changes
   included, through a copy of the index. The working copy, index, stash and branch don't
   change. Untracked files are listed and not sent (`git add` them to send them), and neither
   are ignored files or edits inside the Zam submodule.
2. It stops if anything that differs from trunk looks like a secret. That's a pattern search,
   which can miss one: read the list of files.
3. It pushes that one commit, on top of the newest commit shared with trunk, to a temporary
   branch `test-on-ci/<code>`. **Everything pushed, and the logs, are public, also after the
   branch is deleted.**
4. It starts the same workflows pushes and pull requests use (`zami-ci.yml`,
   `zami-maestro.yml`) on that branch. They get no secrets, and it refuses if the branch's
   copy of them uses secrets or a runner that isn't one of GitHub's free standard ones.
5. It waits, prints the failed tests with their messages and the link, and deletes the branch.
   It exits 0 only if the run succeeded and its log shows tests that ran; 1 for a failure, a
   timeout (`--timeout <minutes>`) or a cancelled run; 2 if it started nothing. A timeout or
   Ctrl-C cancels its own run. If it's killed outright, delete the branch by hand.

**The iPhone flows** (`ios`) run on Linux too, in
[Frostline](https://github.com/crowd-volt/frostline), which runs Apple's simulator system there
but can't compile an app:

1. A Linux job names the native code by its fingerprint: Expo's, plus `patches/` and
   `apps/zami/build-simulator.sh`. It looks for the artifact `ios-shell-<fingerprint>`.
2. If there is none, GitHub's standard macOS runner (`xcode-27`) builds the Release simulator app
   and keeps it for 90 days. That job signs nothing, gets no secret and can only read. **Anyone
   can download the built app.** The runner is free only while the repository is public:
   the command refuses if it isn't.
3. On an arm64 Linux runner, this checkout's web app and JavaScript go into that build, and
   `vpx _maestro ios --frostline` runs the flows on it.

`_testflight` and `_create-screenshots` still need a Mac.

## iOS releases

`_testflight` requires Xcode 27 or later with the iOS 27 SDK or later.

```sh
export ASC_KEY_ID=… ASC_ISSUER_ID=… ASC_KEY_PATH=path/to/AuthKey_….p8
vpx _testflight                # upload (S) Zami to TestFlight
vpx _testflight --app-store    # upload Zami for manual App Store submission
vpx _testflight --export-only  # export a signed Zami .ipa to apps/zami/.build/testflight
```

The key can also come as its contents, in `ASC_KEY_P8`, as CI passes it.

1. With the App Store Connect API key, it finds which of the team's distribution
   certificates is in this Mac's keychain, and keeps an App Store provisioning profile
   for the app current (`com.leonsilicon.zami App Store (_testflight)`, covering every
   distribution certificate of the team), installing it where Xcode looks.
2. It runs `expo prebuild` and signs the app target's Release configuration by hand with
   that certificate and profile. Signing by hand needs no Xcode account and no
   development certificate, so it runs the same here and on CI.
3. It stamps the build number as `1.YYYYMMDD.PATCH`, using the current UTC time (`HHMM`)
   as the numeric patch. It archives the Release configuration and exports or uploads it
   with xcodebuild.

The app record (bundle ID `com.leonsilicon.zami`, team `M76P5G9HXK`) must already exist in
App Store Connect; Apple's API can't create one. `app.json` declares the app's encryption
exempt from export documentation (`ios.config.usesNonExemptEncryption`): it uses only
standard algorithms (Matrix's Olm/Megolm through matrix-sdk-crypto, and AES, HMAC, SHA-2
and PBKDF2).

The **Zami TestFlight** workflow in GitHub Actions builds "(S) Zami". The production
workflow uploads "Zami" from the `production` branch and requires that the app have no
active TestFlight testers. Both use GitHub's `xcode-27` runner and the signing credentials
from the repository's secrets.

## App Store screenshots

Run from the Zami checkout on macOS with Xcode, iOS simulators, and Argent available.

```sh
vpx _create-screenshots
vpx _create-screenshots ipad --out ~/Desktop/zami-screenshots
vpx _create-screenshots iphone --app /path/to/Release-iphonesimulator/Zami.app
```

With no device arguments, the command captures both an iPhone 18 Pro or 17 Pro and a
13-inch iPad Pro (M5 or M4). Use portrait orientation and an English simulator locale.
Use `--iphone-device` or `--ipad-device` to select a compatible simulator by name or UDID. It builds the release simulator
app if you omit `--app`. It installs a copy as **Zami Screenshots** under its own bundle ID
and deep-link scheme, leaving your regular Zami installation and its accounts alone.

The capture build seeds a synthetic Matrix account and renders the real conversation,
space, and Privacy & Safety screens. The [scene list](../plugins/screenshot-scenes.ts)
defines capture order, deep links, and readiness checks. Edit the
[sample Matrix events](../plugins/screenshot-fixture.ts) to refresh the sample rooms and
conversation.

Each attempt writes a new dated folder under `apps/zami/.build/screenshots` (or under
`--out`) with separate iPhone and iPad folders. Files are opaque JPEGs at native
resolution. iPhone uses 1206 × 2622 pixels and iPad uses 2064 × 2752 pixels.
