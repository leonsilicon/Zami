import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  const filename = root.filename();

  if (filename.endsWith("/src/hooks.client.ts")) {
    return editNodes(root, [
      {
        from: 'import "$lib/polyfills";\n',
        to:
          'import "$lib/polyfills";\n' +
          "// Zami: `zam.zami` for plugins, and the plugins that load before the first render.\n" +
          'import { reportStartupScriptError, zamiInit } from "@-/com.leonsilicon.zami.plugins/web";\n',
      },
      {
        contains: "export const handleError:",
        from: "    if (status === 404) return { message };\n",
        to: "    if (reportStartupScriptError(error) || status === 404) return { message };\n",
      },
      {
        contains: "async function init()",
        from: "    await initI18n(detectLocale(appearance?.language));\n}",
        to:
          "    await initI18n(detectLocale(appearance?.language));\n" +
          "    // Zami: the plugins that patch components load before the app's first render.\n" +
          "    await zamiInit();\n}",
      },
    ]);
  }

  if (filename.endsWith("/src/lib/components/settings/PluginsSettings.svelte")) {
    return editNodes(root, [
      {
        contains: "<!-- Installed -->",
        from: `            <p
                class="text-xs font-semibold text-zam-textMuted uppercase tracking-wide mb-3"
            >
                {t("pluginsSettings.installed")}
            </p>`,
        to: `            <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs font-semibold text-zam-textMuted uppercase tracking-wide">
                    {t("pluginsSettings.installed")}
                </p>
                <button
                    type="button"
                    onclick={() => window.location.reload()}
                    disabled={localBusy !== null || Object.values(updateBusy).some(Boolean)}
                    class="inline-flex min-h-11 items-center gap-2 rounded px-3 py-2 text-sm font-semibold text-zam-textPrimary bg-zam-backgroundTertiary hover:bg-zam-messageHover transition-colors disabled:opacity-50"
                >
                    <RefreshCw size={16} aria-hidden="true" />
                    {t("pluginsSettings.refreshZami")}
                </button>
            </div>`,
      },
    ]);
  }

  if (filename.endsWith("/src/lib/i18n/en.ts")) {
    return editNodes(root, [
      {
        from: '    "pluginsSettings.installed": "Installed",\n',
        to:
          '    "pluginsSettings.installed": "Installed",\n' +
          '    "pluginsSettings.refreshZami": "Refresh Zami",\n',
      },
    ]);
  }

  if (filename.endsWith("/src/lib/plugins/loader.ts")) {
    return editNodes(root, [
      {
        from: `export interface PluginLoader {
    enable(p: LoadablePlugin): Promise<boolean>;
    disable(pluginId: string): Promise<void>;
    bootLoad(plugins: LoadablePlugin[]): Promise<void>;`,
        to: `type EnablePlugin = (plugin: LoadablePlugin, onError?: (error: unknown) => void) => Promise<boolean>;
type StartupPluginRunner = (plugin: LoadablePlugin, enable: EnablePlugin) => Promise<boolean>;

export interface PluginLoader {
    enable: EnablePlugin;
    disable(pluginId: string): Promise<void>;
    bootLoad(plugins: LoadablePlugin[], run?: StartupPluginRunner): Promise<void>;`,
      },
      {
        from: "async function enable(p: LoadablePlugin): Promise<boolean>",
        to: "async function enable(p: LoadablePlugin, onError?: (error: unknown) => void): Promise<boolean>",
      },
      {
        contains: "async function enable(",
        from: "            return false;",
        to: "            onError?.(e);\n            return false;",
      },
      {
        from: "async function bootLoad(plugins: LoadablePlugin[]): Promise<void>",
        to: "async function bootLoad(plugins: LoadablePlugin[], run?: StartupPluginRunner): Promise<void>",
      },
      {
        contains: "async function bootLoad(",
        from: "            await enable(p);",
        to: "            if (run) await run(p, enable);\n            else await enable(p);",
      },
    ]);
  }

  if (filename.endsWith("/src/lib/plugins/pluginBoot.ts")) {
    return editNodes(root, [
      {
        from: 'import { t } from "$lib/i18n";\n',
        to:
          'import { t } from "$lib/i18n";\n' +
          'import { finishStartupPluginChecks, runStartupPlugin, trackStartupPluginBundle } from "@-/com.leonsilicon.zami.plugins/web";\n',
      },
      {
        from: "const loader = createPluginLoader(ops);",
        to: `const loader = createPluginLoader(ops);

function loadPluginAtStartup(plugin: LoadablePlugin, enable: typeof loader.enable): Promise<boolean> {
    const id = plugin.manifest.id;
    if (loader.isLoaded(id)) return Promise.resolve(true);
    return runStartupPlugin(plugin, enable, () => {
        // Persist first: a broken plugin may also hang or throw in its unload hook.
        setEnabledFlag(id, false);
        if (readState().plugins[id]?.enabled !== false) {
            throw new Error("Could not disable the plugin");
        }
    });
}`,
      },
      {
        from: "async function blobImport(code: string)",
        to: "async function importPluginBundle(code: string, id: string)",
      },
      {
        contains: "async function blobImport(",
        from: "    try {\n        const mod = (await import(/* @vite-ignore */ url))",
        to: "    trackStartupPluginBundle(id, url);\n    try {\n        const mod = (await import(/* @vite-ignore */ url))",
      },
      {
        from: "function localLoadable(manifest: Manifest): LoadablePlugin {\n",
        to:
          "function localLoadable(manifest: Manifest): LoadablePlugin {\n" +
          "    const blobImport = (code: string) => importPluginBundle(code, manifest.id);\n",
      },
      {
        from: "function repoLoadable(manifest: Manifest, repoRef: string): LoadablePlugin {\n",
        to:
          "function repoLoadable(manifest: Manifest, repoRef: string): LoadablePlugin {\n" +
          "    const blobImport = (code: string) => importPluginBundle(code, manifest.id);\n",
      },
      {
        contains: "function initPlugins()",
        from: "    void loader.bootLoad(toBoot);",
        to: "    void loader.bootLoad(toBoot, loadPluginAtStartup).finally(finishStartupPluginChecks);",
      },
      {
        contains: "function loadLocalPlugin(",
        from: "        if (wasLoaded) await disablePlugin(id);",
        to:
          "        // Keep the saved enabled flag so a fresh startup can retry the new bundle.\n" +
          "        if (wasLoaded) await loader.disable(id);",
      },
      {
        contains: "function updateRepoPlugin(",
        from: "        persisted.manifest = manifest;\n",
        to: "        persisted.manifest = manifest;\n        persisted.enabled = wasEnabled;\n",
      },
      {
        contains: "function updateRepoPlugin(",
        from: "        if (wasLoaded) await disablePlugin(pluginId);",
        to:
          "        // Keep the saved enabled flag so a fresh startup can retry the new bundle.\n" +
          "        if (wasLoaded) await loader.disable(pluginId);",
      },
    ]);
  }

  if (filename.endsWith("/src/lib/plugins/hostApi.ts")) {
    return editNodes(root, [
      {
        kinds: ["function_declaration"],
        contains: "function buildHostApi(",
        from: "\n    const disposeAll = (): void => {\n",
        to: `
    // Zami: \`zam.zami\` (every module of the app, function and component patches, Zam's
    // stores, the native app), built when the plugin first reads it.
    const zamiHost = (globalThis as any).__zamiHost;
    let zami: unknown;
    Object.defineProperty(zam, "zami", {
        enumerable: true,
        configurable: true,
        get: () => (zami ??= zamiHost.createApi({ pluginId, manifest, track })),
    });

    const disposeAll = (): void => {
`,
      },
    ]);
  }

  throw new Error(`zam.zami-plugins codemod: unexpected file ${filename}`);
}
