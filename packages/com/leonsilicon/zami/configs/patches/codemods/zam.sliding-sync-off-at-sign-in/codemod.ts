import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  return editNodes(root, [
    {
      from: "    let useSlidingSync = $state(true);",
      to:
        "    // Zami: off instead, because sliding sync breaks signing in to Beeper. The\n" +
        "    // advanced options below and Debug settings still turn it on.\n" +
        "    let useSlidingSync = $state(false);",
    },
  ]);
}
