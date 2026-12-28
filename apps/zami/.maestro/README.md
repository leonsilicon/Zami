# Maestro flows

End-to-end UI flows for the Zami app, run on a real iOS simulator or Android emulator by
[Maestro](https://maestro.dev). They catch what upstream's jsdom tests can't: a shell that
crashes on Hermes or React Native, a native module that doesn't link, a web app that never
renders in its web view.

## Running

```sh
vpx _maestro                    # the suite (config.yaml) on the zami-maestro iOS simulator
vpx _maestro ios register       # one flow
vpx _maestro android            # the connected Android emulator or device
```

The runner (`packages/com/leonsilicon/zami/maestro`, see its README) installs this
checkout's build of the app and serves its JS from this checkout's Metro on port 8091. It
resets the app before every flow, so each flow starts from a fresh install and launches
the app itself. Flow and JS changes need no rebuild; a native change needs a new build
(`vpx _maestro --build`).

CI runs the suite on an Android emulator (`.github/workflows/zami-maestro.yml`) for
every pull request, and by hand (`gh workflow run zami-maestro.yml`). It uploads each run's logs and failure screenshots
as the `maestro-android` artifact. To run chosen flows there, start the workflow by hand
and list them in its `flows` input. To run them on code that isn't pushed, use
[`vpx _test-on-ci android` or `ios`](../../../packages/com/leonsilicon/zami/dev/README.md#tests-on-github).

Bare Maestro works too, against `vpx _dev`'s Metro on 8081, but without the reset:
`maestro test apps/zami/.maestro` (the suite) or `maestro test apps/zami/.maestro/smoke.yaml`.

## Suite

`config.yaml` lists the flows `vpx _maestro` runs by default. A fresh install has no
session, so they cover Zam's sign-in screen (LoginView), which needs no server:

| flow                    | proves                                                                      |
| ----------------------- | --------------------------------------------------------------------------- |
| `smoke.yaml`            | the shell starts, the web view loads the bundled web app, LoginView renders |
| `advanced-options.yaml` | the advanced options open; a checkbox toggles and reports its checked state |
| `register.yaml`         | LoginView switches to registration; a cold relaunch is back on sign-in      |

Flows for the screens behind sign-in (rooms, end-to-end encryption, settings) need a
Matrix homeserver the runner owns, seeded per flow, like Haniverse's seed server. Until
then they're only exercised by signing in on a device. When the first screen changes, update the gate in `subflows/launch-app.yaml`.

Subflows:

- `subflows/launch-app.yaml`: (re)launch the app against the run's Metro and wait for the
  first screen; fails fast on an error screen.
- `subflows/assert-no-error-screen.yaml`: no red box, LogBox error or "can't reach Metro"
  screen.

## Rules that keep flows honest

These come from Haniverse's suite, where they were learned the hard way.

- **A wait must recognize every legitimate state.** Most failures turn out to be a healthy
  app on a screen the wait didn't list. Read the failure screenshot before you touch a
  timeout.
- **Select by `testID` or accessibility label, never by coordinates.** Use visible text
  for labels the user reads.
- **Maestro matches text as a full-string regex.** Escape regex characters, and use `.*`
  where an element's text has more than the part you match.
- **Don't sleep to synchronize.** Wait on the destination with `extendedWaitUntil`.
- **`runFlow` with `when` checks its condition instantly, and a skipped flow reports
  COMPLETED.** Prove that the element exists before branching on it.
- **Set `retryTapIfNoChange: false` on taps that navigate, toggle or count.** Maestro's
  retry taps again when the screen hasn't changed yet, which on a debug build can be
  mid-transition.
- **Put `-e` before the flow file** when running Maestro by hand: after it, the value is
  ignored. A flow's own `env:` block overrides `-e`, so defaults go in a script expression
  (see `launch-app.yaml`).
