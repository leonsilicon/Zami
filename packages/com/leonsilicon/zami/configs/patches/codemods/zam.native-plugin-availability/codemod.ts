import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  if (root.filename().endsWith("/nativeVault.ts")) {
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function resolveBackend(",
        from: 'if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {',
        to: `if (
        Capacitor.isNativePlatform() &&
        Capacitor.getPlatform() === "android" &&
        Capacitor.isPluginAvailable("NativeVault")
    ) {`,
        marker: 'Capacitor.isPluginAvailable("NativeVault")',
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
