// zami.leonsilicon.com: the static files in public/, on Cloudflare Workers. The custom
// domain makes Cloudflare create the DNS record and the certificate. There's no
// entrypoint: Vite's build copies public/ as is, and cf deploys it as an assets-only Worker.
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "zami-site",
    compatibilityDate: "2026-11-07",
    assets: { notFoundHandling: "404-page" },
    domains: ["zami.leonsilicon.com"],
    workersDev: false,
    previewUrls: false,
  },
});
