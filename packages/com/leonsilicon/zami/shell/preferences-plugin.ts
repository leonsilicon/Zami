// Capacitor's Preferences plugin (@capacitor/preferences): small values kept natively. Zam
// keeps its native session mirror there (nativeSession.ts) and a few flags. Stored in
// SQLite, under Capacitor's own key names (`CapacitorStorage.<key>`).
import Storage from "expo-sqlite/kv-store";
import { PluginError, type ShellPlugin } from "#bridge";

const PREFIX = "CapacitorStorage.";

function key(options: Record<string, unknown>): string {
  if (typeof options.key !== "string") throw new PluginError("Must provide a key");
  return PREFIX + options.key;
}

export function createPreferencesPlugin(): ShellPlugin {
  return {
    name: "Preferences",
    methods: {
      get: async (options) => ({ value: await Storage.getItemAsync(key(options)) }),
      set: async (options) => {
        const value = options.value;
        if (typeof value !== "string") throw new PluginError("Must provide a string value");
        await Storage.setItemAsync(key(options), value);
      },
      remove: async (options) => {
        await Storage.removeItemAsync(key(options));
      },
    },
  };
}
