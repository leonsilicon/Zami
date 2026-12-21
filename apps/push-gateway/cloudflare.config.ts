// zami-push.leonsilicon.com: Zami's Matrix push gateway (@-/com.leonsilicon.zami.push-gateway)
// on Cloudflare Workers. The custom domain makes Cloudflare create the DNS record and the
// certificate. Homeservers post to https://zami-push.leonsilicon.com/_matrix/push/v1/notify.
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "zami-push-gateway",
    compatibilityDate: "2026-11-07",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker.ts",
    domains: ["zami-push.leonsilicon.com"],
    workersDev: false,
    previewUrls: false,
    observability: { enabled: true, headSamplingRate: 1 },
    env: {
      // The pushers' app ids it serves: the production and staging apps' bundle ids.
      APP_IDS: bindings.text("com.leonsilicon.zami,com.leonsilicon.zami.staging"),
      // EXPO_ACCESS_TOKEN (optional) is a secret, so it isn't declared here: from this
      // directory, `vpx cf workers secrets update EXPO_ACCESS_TOKEN --type secret_text`.
    },
  },
});
