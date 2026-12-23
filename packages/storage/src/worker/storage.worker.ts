import { BrowserOpfsAdapter } from "../opfs/browser-adapter";
import type { IKernelRebaseBridge, ISyncTransport } from "../sync/rebase-types";
import { StorageWorkerHost } from "./storage-worker-host";

export interface BindStorageWorkerParams {
  readonly kernelFactory: () => IKernelRebaseBridge;
  readonly syncTransport?: ISyncTransport | undefined;
}

/**
 * Binds a `DedicatedWorkerGlobalScope` `onmessage` listener to `StorageWorkerHost` using
 * `BrowserOpfsAdapter` (Context 6 — persistent OPFS `SyncAccessHandle` owner).
 */
export function bindDedicatedStorageWorker(params: BindStorageWorkerParams): StorageWorkerHost {
  const adapter = new BrowserOpfsAdapter();
  const host = new StorageWorkerHost({
    root: adapter,
    quotaProvider: adapter,
    kernelFactory: params.kernelFactory,
    syncTransport: params.syncTransport,
  });

  const workerScope = globalThis as unknown as DedicatedWorkerGlobalScope;
  workerScope.onmessage = (event: MessageEvent<unknown>): void => {
    void host.handleMessage(event.data).then(({ response, transfer }) => {
      workerScope.postMessage(response, transfer);
    });
  };
  return host;
}
