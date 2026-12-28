# @-/com.leonsilicon.zami.shell

The Zami app: upstream Zam's web app (`@-/com.leonsilicon.zami.web`) in one WebView, and
Capacitor's native side behind it, so Zam's code runs as it does in a native app.

```tsx
<SafeAreaProvider>
  <ZamiShell />
</SafeAreaProvider>
```

## How it's put together

`create-shell.ts` makes the shell's parts once, for as long as the app runs, and
`shell.tsx` draws the screen from their state. Web views, and the documents in them, come
and go. Three things hold for every message, plugin and screen, so none of them has to
see to it:

- **Only the app's own page is heard.** Frames the app embeds (a room's widgets, whose
  address anyone who can edit the room chooses) can reach react-native-webview's message
  handler too. `page-receiver.ts` drops whatever doesn't come from the app's origin, and
  the bootstrap doesn't run in an embedded page.
- **A message belongs to one document.** The bootstrap gives each document an id, which goes
  with everything it posts (`protocol.ts`). The first message of a new document ends the
  last one: its listeners are removed, and an answer that comes late for it is dropped
  (`bridge.ts`), so a page that reloads never hears what another asked for.
- **The web view is drawn from no state** (`WebApp` in `shell.tsx`): what the page says, the
  keyboard and the theme each redraw only the part of the screen they change.

`web-view-state.ts` decides which web view there is and whether it's covered. The system
can end a web view's process, mostly in the background: a new web view takes its place,
covered as at a launch, once the app is in front of the user. After three in a minute, or
when the page can't be loaded, the shell says so and offers to try again.

## Serving the web app

The config plugin (`withZamiShell` from `@-/com.leonsilicon.zami.shell/config-plugin`, which
`apps/zami/app.config.ts` adds) has each native build run `vpx _web build` and copy
the result into the app as `zami-web/`. The native module (`ios/`, `android/`) serves it at
an origin of its own, through hooks the `react-native-webview` codemod adds:

- **iOS:** `zami://localhost`, a WKURLSchemeHandler. WebKit treats a custom scheme as a
  secure context with its own storage (WebCrypto, IndexedDB, localStorage), which a
  `file://` URL isn't.
- **Android:** `https://localhost`, the origin Zam's own Capacitor app uses, from the
  WebViewClient's request interceptor.

The config plugin also keeps AppCompat's emoji font loader (`emoji2`) off on Android. It asks
Google Play services for a font at launch, and Android kills an app that's using a provider
whose process dies, so Play services restarting could close Zami.

Paths that aren't files get `index.html` (SvelteKit's static adapter), byte ranges work for
media, and each HTML page loads two scripts before its own: `/__zami/start.js`, the
bootstrap, and `/__zami/launch.js`, the launch frame with the page it draws. (Zam's CSP
allows same-origin scripts but not inline ones.) Any frame in the web view can load a
script from there, a room's widget too, and the launch page holds names and messages. So
`launch.js` has it only for the page it was linked from: the link in each HTML page carries
a ticket that's good for one request, and without one the script draws nothing.
In a debug build,
`EXPO_PUBLIC_ZAMI_WEB_URL` loads the web app from elsewhere (`vpx _web serve`), with both
as a document-start script instead.

## The launch frame

The first thing the web view paints is the app as it last looked, with a composer that
takes typing and a tab bar that takes a tap, before any of the web app's code has loaded:

1. As the app is left (and a moment after it changes), the page sends a copy of its DOM,
   the launch page (`launch.ts` in `@-/com.leonsilicon.zami.plugins`).
2. The native module keeps it in a file in the app's caches (`ZamiLaunchPage` in `ios/` and
   `android/`) and puts it in `/__zami/launch.js` when a page asks for that. It's up to a
   few megabytes, and React Native's side never holds it.
3. That script draws the page as soon as the document has a body. It tells the shell once
   it has painted (`launchDrawn`), and the shell shows the web view then, without waiting
   for the page to finish loading. A launch with no frame says so (`launchUndrawn`), and
   its web view is shown once the page has loaded. (A load can end before a frame has
   painted, so the end of a load alone doesn't show a web view that's to draw one.)
4. The app takes the frame off once its own shell shows the same thing underneath: a
   composer, and a conversation that has come to rest. What was typed goes to the real
   composer, with the keyboard, and is sent if the frame's send button was pressed. A tab
   that was tapped is the one the app opens on.

Every launch that restores an account draws a frame. The page is drawn whole when the
launch opens on what it shows: the same account at the same width, with the same home
registered. Another build's page is drawn too (an update is the launch with the most to
load), with the new build's stylesheets. Otherwise the frame is the page's chrome alone,
the tab bar, in its place over the app's background: another account's page, another
width's, or a page that was saved as chrome because the app was showing something a launch
doesn't open on. Only a launch that restores no account (the sign-in form) draws nothing.

The launch page is the last screen as it was shown, so it holds what was on it (names,
and messages if a conversation was open) outside Zam's own storage, in the app's sandbox.
It's replaced as the app is used and deleted when the account signs out. The system may
clear the caches: the next launch then shows the app once it has loaded.

## The launch snapshot

A frame needs a web view to be drawn in, and a web view needs React Native to have started
and its own process to have loaded the page. Until then a launch shows the launch snapshot:
a picture of the app's window, which the native module puts over the window as it first
appears, before React Native has loaded (`ZamiLaunchSnapshot` in `ios/` and `android/`).

1. Whenever the page saves a launch page, it says what the app shows (`view` in the
   message, and `launchView` when only that changes). If that's the page, whole, with
   nothing over the app (a dialog isn't part of the page) and the keyboard down, the shell
   takes a picture of its window (`launch-snapshot.ts`). So does the native side as the app
   is left, for a page that's saved once the app is in the background.
2. The next launch shows the picture from its first frame, if the window is the size it
   was. Touches go through it.
3. The shell takes it off once the web view has painted (the frame, or the page with no
   frame). The native side first waits for the web view to put on screen what its page
   drew, which takes a moment longer than drawing it, so nothing shows through in between.
   The picture goes after eight seconds whatever happens.

A picture is only as true as the page it was taken of. When a page is saved and no
picture can be taken, the one that's kept stays if it shows the same room, and otherwise
is cut down to its chrome: the strip above the web view and the tab bar, over the tab
bar's colour. It's forgotten when the account signs out, and when the app's look (its
theme) is no longer the picture's. It's kept in the app's caches, and holds what the
launch page holds.

The colour the shell draws around the web view is the page's theme colour, which the shell
also keeps between launches: the first frame React Native draws has it before the page
has loaded.

## Connecting as the page starts

Reconnecting to the homeserver waits for three answers: the account's push rules, its sync
filter, then the sync for what changed since the app last ran. The SDK asks for them one
after the other, and only once the web app has loaded, opened its stores and replayed the
sync it saved. So the script every page runs first sends them itself, together, before
anything else (`launch-requests.ts`):

1. It reads the account the launch restores from Zam's registry in `localStorage`, the
   requests the launch before made (`zami_launch_requests`, which this script records as
   the app connects), and the token of the sync the app has saved (`zami_saved_sync_token`,
   which the `zam.connect-at-launch` codemod writes whenever the SDK's store saves).
2. It sends those requests with the account's access token, to the account's homeserver
   only.
3. When the app asks for exactly one of them (the same URL, with the same access token), it
   is handed that answer, which is usually there already. The text is given without waiting
   for a turn of the event loop, so the SDK goes from its saved sync straight on to what's
   new.

A request the app never asks for is never used, and neither is one that failed or was
refused: the app then asks the server itself, and handles what it says as before. That
covers a sync from a token the store doesn't have (the app was closed between a sync and
its save), an access token that was refreshed, and an account using sliding sync. An
unused sync answer isn't acknowledged, since only the next sync's token does that: the
server sends what was in it again.

## Capacitor's native side

Zam reaches native code only through Capacitor. The bootstrap (`bootstrap.ts`) defines
what `@capacitor/core` looks for from the native side: `Capacitor.PluginHeaders` (the
plugins implemented here), `nativePromise` / `nativeCallback` (calls, sent as
react-native-webview messages) and `fromNative` (results and events), and
`CapacitorCustomPlatform` with the OS as the platform. The bridge (`bridge.ts`) runs the
calls on the plugins and sends back results and listener events, keeping an event no one
listens to yet when asked (a notification tap that launched the app). The URL that launched
the app is the first document's: Zam asks for it on each load, and a page that reloads
doesn't open it again.

| Plugin            | What Zam uses it for                                                               | Here                                                                              |
| ----------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| App               | sign-in callbacks (`appUrlOpen`, `getLaunchUrl`), the back button, `exitApp`       | Linking, AppState, BackHandler                                                    |
| Browser           | sign-in pages, which redirect to `com.leonsilicon.zami:`                           | an authentication session (expo-web-browser), whose redirect becomes `appUrlOpen` |
| Preferences       | its native session mirror and flags                                                | expo-sqlite's key-value store, under Capacitor's key names                        |
| MediaSaver        | saving attachments, images, videos and exported encryption keys                    | Photos, or a sheet to choose a place in (iOS); Downloads (Android)                |
| PushNotifications | permission, the token its pusher registers, taps, clearing delivered notifications | expo-notifications; the token is an Expo push token for `apps/push-gateway`       |

Registering for pushes needs Apple's or Google's servers and Expo's. A registration that
fails is tried again, after 15 seconds, then a minute, five and thirty. The page says which
conversation is on screen (`roomInView`, from `room-in-view.ts` in
`@-/com.leonsilicon.zami.plugins`), and a push for that one shows no banner while the app
is in use.

On Android only, a UnifiedPush plugin answers Zam's question of whether push can go through
Firebase (yes: PushNotifications' Expo token), which Zam asks before it turns push on.

`Capacitor.getPlatform()` answers `ios` or `android`. Zam's other Android-only plugins
(CallService, FileTransfer, PushDecrypt, …) aren't implemented, so on Android
Zam's calls to them reject as unimplemented, and it falls back where it has a fallback.

In a debug build, `globalThis.__zamiShell.evaluate(code)` (from React Native's debugger)
runs `code` in the page and puts what it returns in `__zamiShell.results[id]`. Safari's Web
Inspector (iOS) and Chrome's DevTools (Android, `chrome://inspect`) attach to the page in
debug builds and in the staging app, so a launch or a stall on a real account can be
profiled from a TestFlight build; the production app isn't inspectable.

The bootstrap also gives the page `window.__zamiShell`: the platform, the plugins, and the
app's id (`appId`: com.leonsilicon.zami, or .staging), which the `zam.zami-pusher` codemod
registers Zam's pusher under.

The WebView sits in the safe area (Zam's layout doesn't pad for a notch) with the page's
`theme-color` around it, and its bottom edge follows the keyboard, so Zam's layout shrinks
instead of scrolling away. `keyboard.ts` works out how much the keyboard covers, which React
Native reports differently on each platform. While it's up the page's root has
`data-zami-keyboard`, and the tab bar gives its room to what's being written. Links to other
sites open in their apps.

## Tests

`__tests__/bridge.test.ts` runs the bootstrap in a sandboxed `window` with the real
`@capacitor/core` and the bridge carrying its messages, through reloads, late answers and
messages from other origins. `__tests__/native-plugins.test.ts` runs the plugins over
stand-ins for Expo's modules, `__tests__/web-view-state.test.ts` the web view's lifecycle
and `__tests__/keyboard.test.ts` the keyboard's measures. `__tests__/launch-frame.test.ts`
runs the launch frame the same way: which launches it draws the saved page on, which get
its tab bar alone, and what a tap on a tab does.
`__tests__/launch-requests.test.ts` runs the launch's first requests against a stand-in
page: which are sent, when an answer is handed over, and when the app asks the server
itself.
