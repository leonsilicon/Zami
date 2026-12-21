// The Worker: @-/com.leonsilicon.zami.push-gateway, configured from cloudflare.config.ts.
import { createGateway } from "@-/com.leonsilicon.zami.push-gateway";

/**
 * Secrets, set with `vpx cf workers secrets update`. Optional, so cloudflare.config.ts doesn't
 * declare them and `Env` (env.d.ts) doesn't know them.
 */
interface Secrets {
  /** Expo's access token, needed once the Expo project turns enhanced push security on. */
  EXPO_ACCESS_TOKEN?: string;
}

export default {
  async fetch(request: Request, env: Env & Secrets): Promise<Response> {
    const appIds = env.APP_IDS.split(",")
      .map((appId) => appId.trim())
      .filter(Boolean);
    return createGateway({ appIds, expoAccessToken: env.EXPO_ACCESS_TOKEN })(request);
  },
};
