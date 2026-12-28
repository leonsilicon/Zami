// Zam's MediaSaver plugin (its native apps' own): saves a file the page already holds, such
// as a decrypted attachment or exported encryption keys (Zam's utils/saveFile.ts). A web
// view has no download manager, so the page hands over the bytes.
import { PluginError, type ShellPlugin } from "#bridge";
import { ZamiShellNative } from "#native";

/** A file's name alone: nothing that would make it a path, or that a file system refuses. */
function fileName(raw: unknown): string {
  const name = (typeof raw === "string" ? raw : "").replaceAll(/[\\/:*?"<>|\p{Cc}]/gu, "_").trim();
  return name === "" || name === "." || name === ".." ? "file" : name.slice(-200);
}

/** A media type without its parameters. */
function mediaType(raw: unknown): string {
  const [type = ""] = typeof raw === "string" ? raw.split(";") : [];
  return type.trim().toLowerCase() || "application/octet-stream";
}

export function createMediaSaverPlugin(): ShellPlugin {
  return {
    name: "MediaSaver",
    methods: {
      save: async ({ data, filename, mimeType }) => {
        if (typeof data !== "string") throw new PluginError("Must provide the file's data");
        await ZamiShellNative.saveMedia(data, fileName(filename), mediaType(mimeType));
      },
    },
  };
}
