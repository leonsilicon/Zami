// `Env`, the Worker's bindings, inferred from cloudflare.config.ts as `cf workers types`
// infers it. Not its generated .cloudflare/types: that imports the config without an
// extension, which the `nodenext` resolution of packages/tsconfig.json can't resolve.
import type { InferEnv, UnwrapConfig } from "cf/config";
import type config from "./cloudflare.config.ts";

type WorkerEnv = InferEnv<UnwrapConfig<UnwrapConfig<typeof config>["worker"]>>;

declare global {
  interface Env extends WorkerEnv {}
}
