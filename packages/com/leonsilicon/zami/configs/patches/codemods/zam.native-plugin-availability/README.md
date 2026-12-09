# @-/com.leonsilicon.zami.configs.patches.codemods.zam.native-plugin-availability

Check for the NativeVault and LinkPage plugins before calling them. On Expo, Zam uses
its existing browser storage and homeserver link previews when those plugins are absent.
