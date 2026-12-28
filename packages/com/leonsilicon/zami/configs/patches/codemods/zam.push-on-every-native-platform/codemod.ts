import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  return editNodes(root, [
    {
      kinds: ["function_declaration"],
      contains: "async function getUnifiedPushStatus()",
      from: "    if (!unifiedPushSupported()) return EMPTY_STATUS;",
      to:
        "    // Zami: push through the PushNotifications plugin on every native platform.\n" +
        "    if (!unifiedPushSupported())\n" +
        "        return { ...EMPTY_STATUS, fcmAvailable: Capacitor.isNativePlatform() };",
    },
  ]);
}
