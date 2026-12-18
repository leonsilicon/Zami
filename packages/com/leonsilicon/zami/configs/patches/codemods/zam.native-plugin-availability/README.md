# @-/com.leonsilicon.zami.configs.patches.codemods.zam.native-plugin-availability

Check for Zam's Android plugins before calling them, since Zami's shell doesn't implement
them; a call to a missing one throws. Zam then takes the path it takes without them:

- NativeVault: browser storage.
- LinkPage: the homeserver's link previews.
- Proxy: no proxy settings, as on the web (the OS owns the proxy). Without this the
  sign-in page's Advanced options failed to open.
- FolderPicker: plugin folders are picked with the WebView's file input.
- GitRefs: branches resolve through GitHub's API.
