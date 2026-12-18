import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  const file = root.filename();
  const kinds = [String(root.root().kind())];
  const edits = (changes: Array<[string, string, string]>) =>
    editNodes(
      root,
      changes.map(([from, to, marker]) => ({ kinds, contains: from, from, to, marker })),
    );
  const web = "@-/com.leonsilicon.zami.plugins/web";

  if (file.endsWith("/builtins/index.ts")) {
    return edits([
      [
        'import type { Manifest } from "../manifest";',
        `import { paperTheme } from "${web}";\nimport type { Manifest } from "../manifest";`,
        "import { paperTheme }",
      ],
      [
        "export const BUILTIN_PLUGINS: BuiltinPlugin[] = [",
        "export const BUILTIN_PLUGINS: BuiltinPlugin[] = [\n    paperTheme,",
        "    paperTheme,",
      ],
    ]);
  }

  if (file.endsWith("/pluginBoot.ts")) {
    return edits([
      [
        'import { BUILTIN_PLUGINS } from "./builtins/index";',
        `import { BUILTIN_PLUGINS } from "./builtins/index";\nimport { paperThemeId, preparePaperTheme } from "${web}";`,
        "import { paperThemeId, preparePaperTheme }",
      ],
      [
        "    setEnabledFlag(pluginId, false);\n}",
        "    setEnabledFlag(pluginId, false);\n    if (pluginId === paperThemeId) preparePaperTheme();\n}",
        "if (pluginId === paperThemeId) preparePaperTheme();",
      ],
    ]);
  }

  if (file.endsWith("/settings.svelte.ts")) {
    // An account with no theme of its own starts on the light preset (Paper's light).
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function readActivePreset(",
        from: '    return "";\n}',
        to: '    return migrateThemeToPresetName("light");\n}',
        marker: 'return migrateThemeToPresetName("light");',
      },
    ]);
  }

  if (file.endsWith("/utils/theme.ts")) {
    return edits([
      [
        'export type Theme = "dark" | "light" | "amoled";',
        `import { syncPaperThemeColor } from "${web}";\n\nexport type Theme = "dark" | "light" | "amoled";`,
        "import { syncPaperThemeColor }",
      ],
      [
        `    if (!colors) return;
    for (const [prop, value] of themeColorsToCssVars(colors)) {
        root.style.setProperty(prop, value);
    }`,
        `    if (colors) {
        for (const [prop, value] of themeColorsToCssVars(colors)) {
            root.style.setProperty(prop, value);
        }
    }
    syncPaperThemeColor();`,
        "    syncPaperThemeColor();",
      ],
    ]);
  }

  if (file.endsWith("/RoomList.svelte")) {
    const selection =
      "border-inline-start: 3px solid var(--zam-accent); background: linear-gradient(to var(--end-side), var(--zam-bg-selected) 85%, var(--zam-bg-secondary));";
    const themedSelection =
      "border-inline-start: 3px solid var(--zami-nav-indicator, var(--zam-accent)); background: var(--zami-nav-selection, linear-gradient(to var(--end-side), var(--zam-bg-selected) 85%, var(--zam-bg-secondary)));";
    return edits([
      [
        'class="h-12 px-4 flex items-center border-b',
        'class="zami-room-list-header h-12 px-4 flex items-center border-b',
        "zami-room-list-header",
      ],
      [
        'class="flex-1 overflow-y-auto">',
        'class="zami-room-list-scroll flex-1 overflow-y-auto">',
        "zami-room-list-scroll",
      ],
      [
        'class="mb-2 w-full flex items-center',
        'class="zami-nav-row mb-2 w-full flex items-center',
        "zami-nav-row",
      ],
      [
        `style={roomsState.showInbox\n                    ? "${selection}`,
        `style={roomsState.showInbox\n                    ? "${themedSelection}`,
        `style={roomsState.showInbox\n                    ? "${themedSelection}`,
      ],
      [
        `style={isActive\n                    ? "${selection}`,
        `style={isActive\n                    ? "${themedSelection}`,
        `style={isActive\n                    ? "${themedSelection}`,
      ],
      [
        `style={isActive\n                            ? "${selection}`,
        `style={isActive\n                            ? "${themedSelection}`,
        `style={isActive\n                            ? "${themedSelection}`,
      ],
    ]);
  }

  if (file.endsWith("/ThemeColorEditor.svelte")) {
    return edits([
      [
        '    import { onDestroy, untrack } from "svelte";',
        `    import { onDestroy, untrack } from "svelte";\n    import { paperThemeStyles } from "${web}";`,
        "import { paperThemeStyles }",
      ],
      [
        "        resolveEffectiveColors,\n        paletteContrastWarnings,",
        "        resolveEffectiveColors,\n        normalizeHex,\n        paletteContrastWarnings,",
        "        normalizeHex,",
      ],
      [
        "    const effective = $derived(resolveEffectiveColors(currentBase, draft));",
        `    const effective = $derived.by(() => {
        const colors = resolveEffectiveColors(currentBase, draft);
        const style = paperThemeStyles();
        if (!style) return colors;

        for (const { key, hexVars, rgbVars } of THEME_TOKENS) {
            if (draft[key]) continue;
            // Display the color chips as painted, including the AA-safe button fills.
            const variable =
                key === "accent" || key === "danger" ? \`--zam-\${key}-fill\` : hexVars[0];
            if (variable) {
                const color = normalizeHex(style.getPropertyValue(variable).trim());
                if (color) colors[key] = color;
            } else if (rgbVars[0]) {
                const rgb = style.getPropertyValue(rgbVars[0]).trim().split(/\\s+/).map(Number);
                if (rgb.length === 3 && rgb.every((value) => Number.isInteger(value) && value >= 0 && value <= 255)) {
                    colors[key] = "#" + rgb.map((value) => value.toString(16).padStart(2, "0")).join("");
                }
            }
        }
        return colors;
    });`,
        "const style = paperThemeStyles();",
      ],
    ]);
  }

  const viewHeaders: Record<string, string> = {
    "AppSettings.svelte":
      "flex items-center gap-2 px-6 py-4 border-b border-zam-divider flex-shrink-0",
    "CallView.svelte":
      "h-12 px-4 flex items-center gap-2 flex-shrink-0 border-b border-zam-divider bg-zam-background",
    "DraftDmView.svelte":
      "h-12 px-4 flex items-center gap-3 border-b border-zam-divider shadow-sm flex-shrink-0",
    "InboxPanel.svelte":
      "h-12 px-4 flex items-center gap-3 border-b border-zam-divider shadow-sm flex-shrink-0",
    "SpaceLandingPanel.svelte":
      "h-12 flex items-center gap-2 px-3 border-b border-zam-backgroundTertiary shrink-0",
  };
  const viewHeader = viewHeaders[file.split("/").at(-1) ?? ""];
  if (viewHeader) {
    return edits([
      [`class="${viewHeader}"`, `class="zami-view-header ${viewHeader}"`, "zami-view-header"],
    ]);
  }

  if (file.endsWith("/AppShell.svelte")) {
    return edits([
      [
        '            : "Zam"}</title',
        '            : "Zami"}</title',
        '            : "Zami"}</title',
      ],
      [
        '<span class="text-5xl font-bold text-zam-textMuted"\n                            >#</span\n                        >',
        '<span class="zami-wordmark-mark" aria-hidden="true"></span>',
        '<span class="zami-wordmark-mark" aria-hidden="true"></span>',
      ],
      [
        'class="relative flex flex-col flex-shrink-0 min-h-0"',
        'class="zami-sidebar zami-sidebar-desktop relative flex flex-col flex-shrink-0 min-h-0"',
        "zami-sidebar-desktop",
      ],
      [
        'class="fixed inset-y-0 left-0 z-40 flex flex-col w-[19.5rem]"',
        'class="zami-sidebar absolute inset-y-0 left-0 z-40 flex flex-col w-[19.5rem]"',
        'class="zami-sidebar absolute',
      ],
      [
        'style="width: calc(4.5rem + {roomListWidth}px);"\n            >\n                <div class="flex flex-1 min-h-0 overflow-hidden">',
        'style="width: {roomListWidth}px;"\n            >\n                <div class="zami-sidebar-body flex flex-1 min-h-0 overflow-hidden">',
        'style="width: {roomListWidth}px;"',
      ],
      [
        'aria-hidden={leftDrawerClosed ? "true" : undefined}\n            >\n                <div class="flex flex-1 min-h-0 overflow-hidden">',
        'aria-hidden={leftDrawerClosed ? "true" : undefined}\n            >\n                <div class="zami-sidebar-body flex flex-1 min-h-0 overflow-hidden">',
        'aria-hidden={leftDrawerClosed ? "true" : undefined}\n            >\n                <div class="zami-sidebar-body',
      ],
    ]);
  }

  if (file.endsWith("/LoginView.svelte")) {
    return edits([
      [
        'class="fixed inset-0 overflow-y-auto bg-zam-backgroundTertiary"',
        'class="zami-login fixed inset-0 overflow-y-auto bg-zam-backgroundTertiary"',
        "zami-login fixed",
      ],
      [
        'class="bg-zam-background rounded-lg shadow-2xl p-8"',
        'class="zami-login-card bg-zam-background rounded-lg shadow-2xl p-8"',
        "zami-login-card bg",
      ],
      [
        `                <div class="text-center mb-8">
                    <img
                        src="/favicon.svg"
                        alt=""
                        aria-hidden="true"
                        class="inline-block w-16 h-16 mb-4"
                    />`,
        `                <div class="zami-login-heading text-center mb-8">
                    <div class="zami-wordmark">
                        <span class="zami-wordmark-mark" aria-hidden="true"></span>
                        Zami
                    </div>`,
        "zami-login-heading text-center",
      ],
    ]);
  }

  return null;
}
