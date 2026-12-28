import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

/**
 * Only the app runs this build, so the other non-web targets that share `PROJECT_URI`
 * (Electron's loopback, an http dev server) never register with it.
 */
export default function codemod(root: SgRoot): string | null {
  const filename = root.filename();

  if (filename.endsWith("/src/lib/matrix/loginRedirect.ts")) {
    return editNodes(root, [
      {
        kinds: ["export_statement"],
        contains: "export const NATIVE_SCHEME",
        from: 'export const NATIVE_SCHEME = "moe.crafty.matrix";',
        to:
          "// Zami: the Zami app's scheme, its `client_uri`'s host reversed (oauth.ts).\n" +
          'export const NATIVE_SCHEME = "com.leonsilicon.zami";',
      },
    ]);
  }

  if (filename.endsWith("/src/lib/matrix/oauth.ts")) {
    return editNodes(root, [
      {
        kinds: ["lexical_declaration"],
        contains: "const PROJECT_URI",
        from: 'const PROJECT_URI = "https://matrix.crafty.moe";',
        to:
          "// Zami: the Zami app's site, which it registers as a native client of.\n" +
          'const PROJECT_URI = "https://zami.leonsilicon.com";',
      },
      {
        kinds: ["object"],
        contains: "client_uri: target.clientUri,",
        from: 'client_name: "Zam",',
        to: 'client_name: "Zami",',
      },
    ]);
  }

  return null;
}
