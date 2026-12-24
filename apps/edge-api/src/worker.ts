import { createEdgeRuntime } from "./runtime";

export interface EdgeWorkerEnv {
  readonly [key: string]: string | undefined;
}

/**
 * Cloudflare Worker entry for the Muejam edge API. Compose the runtime per
 * request/isolate so environment bindings stay request-scoped.
 */
export default {
  async fetch(request: Request, env: EdgeWorkerEnv): Promise<Response> {
    return createEdgeRuntime(env).app.fetch(request);
  },
};
