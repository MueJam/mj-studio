import openNextWorker from "../../../.open-next/worker.js";
import { type EdgeProxyEnv, routeApiRequest } from "./edge-proxy";

export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../../../.open-next/worker.js";

export interface WebWorkerEnv extends EdgeProxyEnv {
  readonly [key: string]: unknown;
}

export interface WebWorkerContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

const worker = {
  async fetch(request: Request, env: WebWorkerEnv, ctx: WebWorkerContext): Promise<Response> {
    const apiResponse = await routeApiRequest(request, env);
    if (apiResponse !== null) return apiResponse;
    return await openNextWorker.fetch(request, env, ctx);
  },
};

export default worker;
