# @-/com.leonsilicon.zami.configs.patches.codemods.zam.zami-plugins

A codemod for upstream Zam, applied when its web app is built, that wires in `zam.zami`
(`@-/com.leonsilicon.zami.plugins`):

- `src/hooks.client.ts`: imports the runtime, and Zam's `init` hook (which SvelteKit awaits
  before it starts the app) loads the plugins that patch components, before the first
  render.
- `src/lib/plugins/hostApi.ts`: each plugin's `zam` gets `zami`, built from
  `globalThis.__zamiHost` when the plugin first reads it.
- `src/lib/plugins/loader.ts` and `pluginBoot.ts`: enabled plugins load through the
  runtime's startup check, which offers to disable one that fails. Reloading or updating a
  plugin keeps it enabled, so a fresh startup can retry the new bundle.
- `src/lib/components/settings/PluginsSettings.svelte` and `src/lib/i18n/en.ts`: a
  "Refresh Zami" button that reloads the page.
