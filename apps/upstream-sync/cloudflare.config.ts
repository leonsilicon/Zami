// zami-upstream-sync.leonsilicon.com/github: relays the Zam fork's push webhooks to the
// zami-upstream-sync.yml workflow. The Vite build emits source maps, and cf deploy uploads them.
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "zami-upstream-sync",
    compatibilityDate: "2026-11-21",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker.ts",
    domains: ["zami-upstream-sync.leonsilicon.com"],
    workersDev: false,
    previewUrls: false,
    observability: { enabled: true, headSamplingRate: 1 },
    env: {
      GITHUB_WEBHOOK_SECRET: bindings.secret(),
      GITHUB_APP_CLIENT_ID: bindings.secret(),
      GITHUB_APP_PRIVATE_KEY: bindings.secret(),
      GITHUB_INSTALLATION_ID: bindings.secret(),
    },
  },
});
