import type { OpfsBlobStore } from "../opfs/blob-store";
import type { ProjectId } from "../types";
import type { BlobStreamRegistry } from "./blob-stream-registry";
import {
  type HandledWorkerMessage,
  type StorageWorkerRequest,
  toOwnedArrayBuffer,
} from "./protocol";

export type BlobWorkerRequest = Exclude<
  StorageWorkerRequest,
  {
    readonly type:
      | "open_project"
      | "close_project"
      | "append_wal"
      | "compact_snapshot"
      | "sync_push";
  }
>;

export interface BlobRpcContext {
  readonly projectId: ProjectId;
  readonly blobStore: OpfsBlobStore;
  readonly streams: BlobStreamRegistry;
}

/** Dispatches blob, chunked streaming, LRU quota, and promotion RPCs for one open project. */
export async function dispatchBlobRpc(
  ctx: BlobRpcContext,
  req: BlobWorkerRequest,
): Promise<HandledWorkerMessage> {
  const b = ctx.blobStore;
  if (req.type === "blob_has_proxy") {
    const exists = await b.hasProxy(req.assetSha256);
    return { response: { ok: true, requestId: req.requestId, payload: { exists } }, transfer: [] };
  }
  if (req.type === "blob_write_original") {
    await b.writeOriginal(req.assetSha256, req.bytes);
    return {
      response: { ok: true, requestId: req.requestId, payload: { ok: true } },
      transfer: [],
    };
  }
  if (req.type === "blob_write_peaks") {
    await b.writePeaks(req.assetSha256, req.mjpkBytes);
    return {
      response: { ok: true, requestId: req.requestId, payload: { ok: true } },
      transfer: [],
    };
  }
  if (req.type === "blob_write_semantic") {
    await b.writeSemanticJson(req.assetSha256, req.jsonText);
    return {
      response: { ok: true, requestId: req.requestId, payload: { ok: true } },
      transfer: [],
    };
  }
  if (req.type === "blob_read") {
    return handleBlobRead(ctx, req);
  }
  if (
    req.type === "blob_stream_open" ||
    req.type === "blob_stream_chunk" ||
    req.type === "blob_stream_commit" ||
    req.type === "blob_stream_abort"
  ) {
    return handleBlobStream(ctx, req);
  }
  return handleQuotaOrPromotion(ctx, req);
}

async function handleBlobRead(
  ctx: BlobRpcContext,
  req: Extract<StorageWorkerRequest, { readonly type: "blob_read" }>,
): Promise<HandledWorkerMessage> {
  const b = ctx.blobStore;
  if (req.kind === "semantic") {
    const jsonText = await b.readSemanticJson(req.assetSha256);
    return {
      response: { ok: true, requestId: req.requestId, payload: { jsonText } },
      transfer: [],
    };
  }
  const bytes =
    req.kind === "original"
      ? await b.readOriginal(req.assetSha256)
      : req.kind === "proxy"
        ? await b.readProxy(req.assetSha256)
        : await b.readPeaks(req.assetSha256);
  const ownedBuf = toOwnedArrayBuffer(bytes);
  return {
    response: { ok: true, requestId: req.requestId, payload: { bytes: new Uint8Array(ownedBuf) } },
    transfer: [ownedBuf],
  };
}

async function handleBlobStream(
  ctx: BlobRpcContext,
  req: Extract<
    StorageWorkerRequest,
    {
      readonly type:
        | "blob_stream_open"
        | "blob_stream_chunk"
        | "blob_stream_commit"
        | "blob_stream_abort";
    }
  >,
): Promise<HandledWorkerMessage> {
  if (req.type === "blob_stream_open") {
    ctx.streams.assertCanOpen(ctx.projectId);
    const stream =
      req.streamKind === "proxy"
        ? await ctx.blobStore.openProxyStream(req.assetSha256 ?? "")
        : await ctx.blobStore.openExportStream(req.exportId ?? "", req.ext ?? "mp4");
    let streamId: string;
    try {
      streamId = ctx.streams.register(ctx.projectId, stream);
    } catch (err) {
      await stream.abort();
      throw err;
    }
    return {
      response: { ok: true, requestId: req.requestId, payload: { streamId } },
      transfer: [],
    };
  }
  if (req.type === "blob_stream_chunk") {
    await ctx.streams.writeChunk(ctx.projectId, req.streamId, req.position, req.data);
    return {
      response: { ok: true, requestId: req.requestId, payload: { ok: true } },
      transfer: [],
    };
  }
  if (req.type === "blob_stream_commit") {
    await ctx.streams.commit(ctx.projectId, req.streamId);
    return {
      response: { ok: true, requestId: req.requestId, payload: { committed: true } },
      transfer: [],
    };
  }
  await ctx.streams.abort(ctx.projectId, req.streamId);
  return {
    response: { ok: true, requestId: req.requestId, payload: { aborted: true } },
    transfer: [],
  };
}

async function handleQuotaOrPromotion(
  ctx: BlobRpcContext,
  req: Extract<
    StorageWorkerRequest,
    { readonly type: "enforce_quota" | "get_promotion_state" | "transition_promotion_state" }
  >,
): Promise<HandledWorkerMessage> {
  if (req.type === "enforce_quota") {
    const report = await ctx.blobStore.enforceQuotaBudget(req.minFreeBytes);
    return { response: { ok: true, requestId: req.requestId, payload: report }, transfer: [] };
  }
  if (req.type === "get_promotion_state") {
    const record = ctx.blobStore.getPromotionState(req.assetSha256);
    return { response: { ok: true, requestId: req.requestId, payload: record }, transfer: [] };
  }
  const detail = {
    ...(req.r2Key !== undefined ? { r2Key: req.r2Key } : {}),
    ...(req.errorMessage !== undefined ? { errorMessage: req.errorMessage } : {}),
  };
  const record = await ctx.blobStore.transitionPromotionState(
    req.assetSha256,
    req.nextState,
    detail,
  );
  return { response: { ok: true, requestId: req.requestId, payload: record }, transfer: [] };
}
