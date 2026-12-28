# @-/com.leonsilicon.zami.configs.patches.codemods.zam.native-plugin-availability

Check for these Zam plugins before calling them, since Zami's shell doesn't implement them
and Zam doesn't catch the error of a call to a missing one. Zam then takes the path it takes
without them:

- NativeVault: browser storage.
- Proxy: no proxy settings, as on the web (the OS owns the proxy). Without this the
  sign-in page's Advanced options failed to open.
- FolderPicker: plugin folders are picked with the WebView's file input.
