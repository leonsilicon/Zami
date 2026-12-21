// What the config plugin puts in the Android app's manifest.
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { withoutEmojiFont } from "#config-plugin";

type Manifest = Parameters<typeof withoutEmojiFont>[0];

function manifestWith(application: object): Manifest {
  return { manifest: { application: [application] } } as unknown as Manifest;
}

const removal = {
  $: { "android:name": "androidx.emoji2.text.EmojiCompatInitializer", "tools:node": "remove" },
};

test("the emoji font loader is taken out of the libraries' start-up, once", () => {
  const manifest = manifestWith({});
  withoutEmojiFont(withoutEmojiFont(manifest));
  assert.deepEqual(manifest.manifest.application, [
    {
      provider: [
        {
          $: {
            "android:name": "androidx.startup.InitializationProvider",
            "android:authorities": "${applicationId}.androidx-startup",
            "android:exported": "false",
            "tools:node": "merge",
          },
          "meta-data": [removal],
        },
      ],
    },
  ]);
});

test("a start-up provider the manifest has already keeps its own entries", () => {
  const other = { $: { "android:name": "com.example.Initializer" } };
  const startup = {
    $: { "android:name": "androidx.startup.InitializationProvider" },
    "meta-data": [other],
  };
  withoutEmojiFont(manifestWith({ provider: [startup] }));
  assert.deepEqual(startup["meta-data"], [other, removal]);
});
