import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export default function codemod(root: SgRoot): string | null {
  if (root.filename().endsWith("/livekitCall.ts")) {
    return editNodes(root, [
      {
        // Upstream drops each element's stream on hang-up; stop playback too.
        kinds: ["function_declaration"],
        contains: "async function leaveVoiceCallInternal()",
        from: "        for (const el of call.audioEls) {\n            el.srcObject = null;",
        to: "        for (const el of call.audioEls) {\n            el.pause();\n            el.srcObject = null;",
      },
      {
        kinds: ["function_declaration"],
        contains: "async function joinVoiceCall(",
        from: "            for (const el of call.audioEls) el.remove();\n            call.audioEls.clear();",
        to: "            for (const track of call.elByTrack.keys()) detachRemoteAudio(call, track);",
      },
      {
        kinds: ["function_declaration"],
        contains: "function detachRemoteAudio(",
        from: "    el.srcObject = null;\n    el.remove();",
        to: "    el.pause();\n    el.srcObject = null;\n    el.remove();",
      },
    ]);
  }

  return editNodes(root, [
    {
      kinds: ["lexical_declaration"],
      contains: "let sinkId: string | null",
      from: "let sinkId: string | null = null;",
      to: `let sinkId: string | null = null;
const pendingTones = new Map<OscillatorNode, boolean>();

function closeSoundContext(): void {
    if (!ctx) return;
    const closing = ctx;
    ctx = null;
    master = null;
    ringGain = null;
    pendingTones.clear();
    void closing.close().catch(() => {});
}

// iOS can freeze the audio clock on backgrounding before a short cue ends.
// Drop those cues before WebKit can resume them on the next foreground.
if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
        const capacitor = (window as Window & { Capacitor?: { getPlatform?(): string } }).Capacitor;
        if (!document.hidden || capacitor?.getPlatform?.() !== "ios") return;
        // Leave an incoming ringtone alone.
        if (![...pendingTones.values()].includes(true)) closeSoundContext();
    });
}`,
    },
    {
      kinds: ["function_declaration"],
      contains: "function scheduleSegments(",
      from: `        osc.onended = () => {
            osc.disconnect();
            gain.disconnect();
        };`,
      to: `        if (dest === master || dest === ringGain) pendingTones.set(osc, out !== undefined);
        osc.onended = () => {
            osc.disconnect();
            gain.disconnect();
            if (pendingTones.delete(osc) && pendingTones.size === 0) closeSoundContext();
        };`,
    },
    {
      kinds: ["function_declaration"],
      contains: "function startRingtone()",
      from: `            if (!ctx || stopping.length === 0) return;
            const t = ctx.currentTime;`,
      to: `            if (!ctx || !stopping.some((osc) => pendingTones.has(osc))) return;
            const t = ctx.currentTime;`,
    },
    {
      kinds: ["function_declaration"],
      contains: "function startRingtone()",
      from: `            for (const osc of stopping) {
                try {`,
      to: `            for (const osc of stopping) {
                if (!pendingTones.has(osc)) continue;
                pendingTones.set(osc, false);
                try {`,
    },
  ]);
}
