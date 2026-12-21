import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  if (root.filename().endsWith("/nativeVault.ts")) {
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function resolveBackend(",
        from: "if (Capacitor.isNativePlatform() && isMobileNative()) {",
        to: `if (
        Capacitor.isNativePlatform() &&
        isMobileNative() &&
        Capacitor.isPluginAvailable("NativeVault")
    ) {`,
        marker: 'Capacitor.isPluginAvailable("NativeVault")',
      },
    ]);
  }

  if (root.filename().endsWith("/proxyBridge.ts")) {
    // The app-wide proxy, as on the web: the OS owns it.
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function proxyBridge(",
        from: "    if (Capacitor.isNativePlatform() && isMobileNative())\n        return androidBridge();",
        to: `    if (
        Capacitor.isNativePlatform() &&
        isMobileNative() &&
        Capacitor.isPluginAvailable("Proxy")
    )
        return androidBridge();`,
        marker: 'Capacitor.isPluginAvailable("Proxy")',
      },
    ]);
  }

  if (root.filename().endsWith("/androidFolder.ts")) {
    // Plugin folders are picked with the WebView's file input instead.
    return editNodes(root, [
      {
        kinds: ["import_statement"],
        contains: 'registerPlugin } from "@capacitor/core"',
        from: 'import { registerPlugin } from "@capacitor/core";',
        to: 'import { Capacitor, registerPlugin } from "@capacitor/core";',
        marker: "import { Capacitor, registerPlugin }",
      },
      {
        kinds: ["function_declaration"],
        contains: "function canPickAndroidFolder(",
        from: "return isMobileNative();",
        to: 'return isMobileNative() && Capacitor.isPluginAvailable("FolderPicker");',
        marker: 'Capacitor.isPluginAvailable("FolderPicker")',
      },
    ]);
  }

  if (root.filename().endsWith("/commitSha.ts")) {
    // Branches resolve through GitHub's API instead.
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function isMobileNativePlatform(",
        from: "return Capacitor.isNativePlatform() && isMobileNative();",
        to: 'return Capacitor.isNativePlatform() && isMobileNative() && Capacitor.isPluginAvailable("GitRefs");',
        marker: 'Capacitor.isPluginAvailable("GitRefs")',
      },
    ]);
  }

  return editNodes(root, [
    {
      kinds: ["function_declaration"],
      contains: "function isAndroid(",
      from: "return Capacitor.isNativePlatform() && isMobileNative();",
      to: 'return Capacitor.isNativePlatform() && isMobileNative() && Capacitor.isPluginAvailable("LinkPage");',
      marker: 'Capacitor.isPluginAvailable("LinkPage")',
    },
  ]);
}
