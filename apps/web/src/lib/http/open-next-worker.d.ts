declare module "*.open-next/worker.js" {
  interface OpenNextWorker {
    fetch(request: Request, env: unknown, ctx: unknown): Promise<Response>;
  }
  const worker: OpenNextWorker;
  export default worker;
  export const BucketCachePurge: unknown;
  export const DOQueueHandler: unknown;
  export const DOShardedTagCache: unknown;
}
