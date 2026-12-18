# @-/com.leonsilicon.zami.configs.patches.codemods.zam.zami-pusher

Zami uses its own push gateway (`apps/push-gateway`) to deliver notifications through
Expo. This codemod adapts Zam's native pusher and notification callbacks.

- on iOS, `initPush()` takes Zam's PushNotifications ("fcm") path, as on Android, instead
  of Zam's sideload relays (Bark, ntfy, Companion PWA): the shell hands it an Expo push
  token there. The path is found through `getUnifiedPushStatus()`, which
  `zam.push-on-every-native-platform` makes report it available on iOS. Notification
  settings on iOS show the OS permission prompt, as elsewhere, and not Zam's iOS push
  picker for those relays, which would do nothing in Zami;
- `app_id` is the app's own id (com.leonsilicon.zami, or com.leonsilicon.zami.staging),
  which the gateway serves (its `APP_IDS`), read from the shell's bootstrap
  (`__zamiShell.appId`);
- it's "Zami", on "iOS (…)" or "Android (…)", which is how a homeserver lists it (Element's
  session list shows it), and how Zam finds its own stale pushers;
- `default_payload.expo` is the alert the OS shows (Expo message fields): Zam's generic
  "New message" with the default sound, since pushes are `event_id_only` and carry no
  message content.
- The app resolves the opaque account tag on the device for notification taps and
  dismissal. It also recognizes the account field sent by older pushers.
