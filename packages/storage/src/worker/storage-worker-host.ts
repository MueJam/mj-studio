import { isStorageError, StorageError } from "../errors";
import { OpfsBlobStore } from "../opfs/blob-store";
import { PendingTxStore, validatePendingTxContiguity } from "../opfs/pending-tx-store";
import type { IOpfsRoot, IStorageQuotaProvider } from "../opfs/ports";
import { hexToBytes32 } from "../opfs/wal-codec";
import { OpfsWalStore, type WalStoreOptions } from "../opfs/wal-store";
import type {
  ConflictResolutionMap,
  IKernelRebaseBridge,
  ISyncTransport,
  LocalPendingTx,
} from "../sync/rebase-types";
import { ProjectSyncClient } from "../sync/sync-client";
import { type ProjectId, validateProjectId } from "../types";
import { dispatchBlobRpc } from "./blob-rpc-handler";
import { BlobStreamRegistry } from "./blob-stream-registry";
import {
  type HandledWorkerMessage,
  type StorageWorkerRequest,
  StorageWorkerRequestSchema,
} from "./protocol";

interface ProjectSession {
  readonly projectId: ProjectId;
  readonly walStore: OpfsWalStore;
  readonly blobStore: OpfsBlobStore;
  readonly pendingTxStore: PendingTxStore;
  activeKernel: IKernelRebaseBridge;
}

export interface StorageWorkerHostOptions {
  readonly root: IOpfsRoot;
  readonly quotaProvider: IStorageQuotaProvider;
  readonly kernelFactory: () => IKernelRebaseBridge;
  readonly syncTransport?: ISyncTransport | undefined;
  readonly walOptions?: WalStoreOptions | undefined;
  readonly clockMs?: (() => number) | undefined;
}

function extractRequestId(raw: unknown): string {
  if (typeof raw === "object" && raw !== null && "requestId" in raw) {
    const id = (raw as { requestId?: unknown }).requestId;
    if (typeof id === "string" && id.length > 0) {
      return id;
    }
  }
  return "unknown";
}

function toErrorResponse(requestId: string, err: unknown): HandledWorkerMessage {
  if (isStorageError(err)) {
    return {
      response: { ok: false, requestId, error: { code: err.code, message: err.message } },
      transfer: [],
    };
  }
  const message = err instanceof Error ? err.message : "Unknown storage worker error.";
  return {
    response: { ok: false, requestId, error: { code: "SYNC_PROTOCOL_ERROR", message } },
    transfer: [],
  };
}

/**
 * Dedicated Storage Worker host (Context 6) owning exclusive OPFS `SyncAccessHandle` locks,
 * per-project serialized queues, streaming blob writes, and post-409 atomic WAL compaction.
 */
export class StorageWorkerHost {
  private readonly options: StorageWorkerHostOptions;
  private readonly sessions = new Map<ProjectId, ProjectSession>();
  private readonly projectQueues = new Map<ProjectId, Promise<void>>();
  private readonly streams = new BlobStreamRegistry();

  constructor(options: StorageWorkerHostOptions) {
    this.options = options;
  }

  async handleMessage(rawMessage: unknown): Promise<HandledWorkerMessage> {
    const fallbackId = extractRequestId(rawMessage);
    const parsed = StorageWorkerRequestSchema.safeParse(rawMessage);
    if (!parsed.success) {
      return {
        response: {
          ok: false,
          requestId: fallbackId,
          error: { code: "SYNC_PROTOCOL_ERROR", message: "Invalid StorageWorkerRequest schema." },
        },
        transfer: [],
      };
    }

    const req = parsed.data;
    let projectId: ProjectId;
    try {
      projectId = validateProjectId(req.projectId);
    } catch (err) {
      return toErrorResponse(req.requestId, err);
    }

    return this.enqueueForProject(projectId, async () => {
      try {
        return await this.dispatch(projectId, req);
      } catch (err) {
        return toErrorResponse(req.requestId, err);
      }
    });
  }

  private enqueueForProject<T>(projectId: ProjectId, task: () => Promise<T>): Promise<T> {
    const prev = this.projectQueues.get(projectId) ?? Promise.resolve();
    const resultPromise = prev.then(task, task);
    const tail = resultPromise.then(
      () => undefined,
      () => undefined,
    );
    const cleanup = tail.finally(() => {
      if (this.projectQueues.get(projectId) === cleanup) {
        this.projectQueues.delete(projectId);
      }
    });
    this.projectQueues.set(projectId, cleanup);
    return resultPromise;
  }

  private requireSession(projectId: ProjectId): ProjectSession {
    const session = this.sessions.get(projectId);
    if (session === undefined) {
      throw new StorageError("OPFS_UNAVAILABLE", `Project '${projectId}' is not open.`);
    }
    return session;
  }

  private async dispatch(
    projectId: ProjectId,
    req: StorageWorkerRequest,
  ): Promise<HandledWorkerMessage> {
    if (req.type === "open_project") return this.handleOpenProject(projectId, req.requestId);
    if (req.type === "close_project") return this.handleCloseProject(projectId, req.requestId);
    const session = this.requireSession(projectId);
    if (req.type === "append_wal" || req.type === "compact_snapshot" || req.type === "sync_push") {
      return this.dispatchWalOrSync(session, req);
    }
    return dispatchBlobRpc({ projectId, blobStore: session.blobStore, streams: this.streams }, req);
  }

  private async handleOpenProject(
    projectId: ProjectId,
    requestId: string,
  ): Promise<HandledWorkerMessage> {
    if (this.sessions.has(projectId)) {
      throw new StorageError("LOCK_HELD", `Project '${projectId}' is already open in this worker.`);
    }
    const walStore = await OpfsWalStore.open({
      root: this.options.root,
      quotaProvider: this.options.quotaProvider,
      projectId,
      ...(this.options.walOptions !== undefined ? { options: this.options.walOptions } : {}),
    });
    try {
      const blobStore = await OpfsBlobStore.open({
        root: this.options.root,
        quotaProvider: this.options.quotaProvider,
        projectId,
        ...(this.options.clockMs !== undefined ? { clockMs: this.options.clockMs } : {}),
      });
      const pendingTxStore = await PendingTxStore.load(this.options.root, projectId);
      const activeKernel = this.options.kernelFactory();
      const hydration = await walStore.hydrate(activeKernel);
      let synced = await walStore.loadSyncedSnapshot();
      if (synced === null) {
        synced = {
          baseRev: activeKernel.snapshotRev(),
          docHashBytes: hexToBytes32(activeKernel.docHashHex()),
          snapshotCbor: activeKernel.canonicalSnapshotCbor(),
        };
        await walStore.saveSyncedSnapshot(synced);
      }
      this.sessions.set(projectId, {
        projectId,
        walStore,
        blobStore,
        pendingTxStore,
        activeKernel,
      });
      return {
        response: {
          ok: true,
          requestId,
          payload: { hydration, persisted: walStore.isPersisted() },
        },
        transfer: [],
      };
    } catch (err) {
      await walStore.close();
      throw err;
    }
  }

  private async handleCloseProject(
    projectId: ProjectId,
    requestId: string,
  ): Promise<HandledWorkerMessage> {
    const session = this.sessions.get(projectId);
    await this.streams.abortAllForProject(projectId);
    if (session !== undefined) {
      this.sessions.delete(projectId);
      await session.walStore.close();
    }
    return { response: { ok: true, requestId, payload: { closed: true } }, transfer: [] };
  }

  private async dispatchWalOrSync(
    session: ProjectSession,
    req: Extract<
      StorageWorkerRequest,
      { readonly type: "append_wal" | "compact_snapshot" | "sync_push" }
    >,
  ): Promise<HandledWorkerMessage> {
    if (req.type === "append_wal") {
      const candidate = session.activeKernel.fork();
      candidate.replayWalEnvelopeCbor(req.envelopeCbor);
      const res = await session.walStore.appendEnvelope(
        req.envelopeCbor,
        req.autoCompact ? candidate : undefined,
      );
      if (req.pendingLocalTx !== undefined) {
        await session.pendingTxStore.append(req.pendingLocalTx as unknown as LocalPendingTx);
      }
      session.activeKernel = candidate;
      return { response: { ok: true, requestId: req.requestId, payload: res }, transfer: [] };
    }
    if (req.type === "compact_snapshot") {
      const res = await session.walStore.compact(session.activeKernel);
      return { response: { ok: true, requestId: req.requestId, payload: res }, transfer: [] };
    }
    return this.handleSyncPush(session, req);
  }

  private handleNoPendingSync(
    session: ProjectSession,
    syncedBaseRev: number,
    requestId: string,
  ): HandledWorkerMessage {
    if (session.activeKernel.snapshotRev() !== syncedBaseRev) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `Cannot sync with empty pendingLocalTxs while activeKernel rev (${session.activeKernel.snapshotRev()}) differs from synced baseline (${syncedBaseRev}).`,
      );
    }
    return {
      response: {
        ok: true,
        requestId,
        payload: {
          status: "synced",
          serverRev: syncedBaseRev,
          docHashHex: session.activeKernel.docHashHex(),
        },
      },
      transfer: [],
    };
  }

  private async handleSyncPush(
    session: ProjectSession,
    req: Extract<StorageWorkerRequest, { readonly type: "sync_push" }>,
  ): Promise<HandledWorkerMessage> {
    if (this.options.syncTransport === undefined) {
      throw new StorageError(
        "OPFS_UNAVAILABLE",
        "No ISyncTransport configured on StorageWorkerHost.",
      );
    }
    const syncedRecord = await session.walStore.loadSyncedSnapshot();
    if (syncedRecord === null) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Missing synced-snapshot.bin baseline for sync.");
    }
    const pendingLocalTxs = session.pendingTxStore.list();
    if (pendingLocalTxs.length === 0) {
      return this.handleNoPendingSync(session, syncedRecord.baseRev, req.requestId);
    }
    validatePendingTxContiguity(
      syncedRecord.baseRev,
      session.activeKernel.snapshotRev(),
      pendingLocalTxs,
    );
    const baseKernel = this.options.kernelFactory();
    baseKernel.loadSnapshotCbor(syncedRecord.snapshotCbor);

    const client = new ProjectSyncClient(this.options.syncTransport);
    const outcome = await client.syncPending({
      projectId: session.projectId,
      baseKernelAtExpectedRev: baseKernel,
      expectedRev: syncedRecord.baseRev,
      pendingLocalTxs,
      resolutions: req.resolutions as unknown as ConflictResolutionMap | undefined,
      orphanPolicyCode: req.orphanPolicyCode,
    });

    if (outcome.status === "conflicts_detected") {
      return { response: { ok: true, requestId: req.requestId, payload: outcome }, transfer: [] };
    }
    if (outcome.status === "rebased_and_pushed") {
      return this.commitRebasedSync(session, req.requestId, outcome);
    }
    return this.commitCleanSync(session, req.requestId, outcome);
  }

  private async commitRebasedSync(
    session: ProjectSession,
    requestId: string,
    outcome: Extract<
      Awaited<ReturnType<ProjectSyncClient["syncPending"]>>,
      { readonly status: "rebased_and_pushed" }
    >,
  ): Promise<HandledWorkerMessage> {
    if (outcome.serverRev !== outcome.rebasedKernel.snapshotRev()) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `Rebased serverRev (${outcome.serverRev}) does not match rebasedKernel rev (${outcome.rebasedKernel.snapshotRev()}).`,
      );
    }
    session.activeKernel = outcome.rebasedKernel;
    await session.walStore.compact(outcome.rebasedKernel);
    await session.walStore.saveSyncedSnapshot({
      baseRev: outcome.rebasedKernel.snapshotRev(),
      docHashBytes: hexToBytes32(outcome.rebasedKernel.docHashHex()),
      snapshotCbor: outcome.rebasedKernel.canonicalSnapshotCbor(),
    });
    await session.pendingTxStore.clear();
    return {
      response: {
        ok: true,
        requestId,
        payload: {
          status: outcome.status,
          serverRev: outcome.serverRev,
          docHashHex: outcome.docHashHex,
          rebasedDocHashHex: outcome.rebasedKernel.docHashHex(),
        },
      },
      transfer: [],
    };
  }

  private async commitCleanSync(
    session: ProjectSession,
    requestId: string,
    outcome: Extract<
      Awaited<ReturnType<ProjectSyncClient["syncPending"]>>,
      { readonly status: "synced" }
    >,
  ): Promise<HandledWorkerMessage> {
    if (outcome.serverRev !== session.activeKernel.snapshotRev()) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `HTTP 200 serverRev (${outcome.serverRev}) does not match activeKernel rev (${session.activeKernel.snapshotRev()}).`,
      );
    }
    await session.walStore.saveSyncedSnapshot({
      baseRev: session.activeKernel.snapshotRev(),
      docHashBytes: hexToBytes32(session.activeKernel.docHashHex()),
      snapshotCbor: session.activeKernel.canonicalSnapshotCbor(),
    });
    await session.pendingTxStore.clear();
    return { response: { ok: true, requestId, payload: outcome }, transfer: [] };
  }

  /** Cleanly aborts all active staging streams and closes every OPFS SyncAccessHandle. */
  async disposeAll(): Promise<void> {
    await this.streams.abortAll();
    const sessions = [...this.sessions.values()];
    this.sessions.clear();
    this.projectQueues.clear();
    for (const s of sessions) {
      await s.walStore.close();
    }
  }
}
