import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  const filename = root.filename();
  const edit = filename.endsWith("/src/lib/androidUpdater.ts")
    ? {
        name: "isAndroidUpdater",
        from:
          "    return (\n" +
          '        Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"\n' +
          "    );",
      }
    : filename.endsWith("/src/lib/androidWebBundle.ts")
      ? {
          name: "isAndroidWebBundle",
          from: "    return Capacitor.isNativePlatform() && isMobileNative();",
        }
      : null;
  if (edit === null) return null;
  return editNodes(root, [
    {
      kinds: ["function_declaration"],
      contains: `function ${edit.name}(): boolean`,
      from: edit.from,
      to:
        "    // Zami: never. Zami's builds come from the App Store, Google Play and TestFlight.\n" +
        "    return false;",
    },
  ]);
}
