import { z } from "zod";
import type { StorageErrorCode } from "../errors";
import { MAX_CBOR_ENVELOPE_BYTES, MAX_SEMANTIC_JSON_BYTES } from "../types";
import { ConflictResolutionSchema, LocalPendingTxSchema } from "./protocol-schemas";

const BoundedBytesSchema = z
  .instanceof(Uint8Array)
  .refine((b) => b.byteLength <= MAX_CBOR_ENVELOPE_BYTES, {
    message: "Payload exceeds 16 MiB cap.",
  });

const ReqBase = {
  requestId: z.string().min(1).max(128),
  projectId: z.string().min(1).max(256),
};

const PromotionStateSchema = z.enum([
  "LocalOnly",
  "Hashing",
  "Uploading",
  "Verified",
  "CloudBacked",
]);

/** Zod trust-boundary schema for every message entering the Dedicated Storage Worker (Context 6). */
export const StorageWorkerRequestSchema = z.discriminatedUnion("type", [
  z.object({ ...ReqBase, type: z.literal("open_project") }),
  z.object({
    ...ReqBase,
    type: z.literal("append_wal"),
    envelopeCbor: BoundedBytesSchema,
    autoCompact: z.boolean().optional(),
    pendingLocalTx: LocalPendingTxSchema.optional(),
  }),
  z.object({ ...ReqBase, type: z.literal("compact_snapshot") }),
  z.object({ ...ReqBase, type: z.literal("close_project") }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_has_proxy"),
    assetSha256: z.string().min(1).max(128),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_write_original"),
    assetSha256: z.string().min(1).max(128),
    bytes: z.instanceof(Uint8Array),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_write_peaks"),
    assetSha256: z.string().min(1).max(128),
    mjpkBytes: BoundedBytesSchema,
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_write_semantic"),
    assetSha256: z.string().min(1).max(128),
    jsonText: z.string().max(MAX_SEMANTIC_JSON_BYTES),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_read"),
    kind: z.enum(["original", "proxy", "peaks", "semantic"]),
    assetSha256: z.string().min(1).max(128),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_stream_open"),
    streamKind: z.enum(["proxy", "export"]),
    assetSha256: z.string().min(1).max(128).optional(),
    exportId: z.string().min(1).max(128).optional(),
    ext: z.enum(["mp4", "webm"]).optional(),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_stream_chunk"),
    streamId: z.string().min(1).max(128),
    position: z.number().int().nonnegative().safe(),
    data: z.instanceof(Uint8Array),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_stream_commit"),
    streamId: z.string().min(1).max(128),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("blob_stream_abort"),
    streamId: z.string().min(1).max(128),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("enforce_quota"),
    minFreeBytes: z.number().int().nonnegative().safe().optional(),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("get_promotion_state"),
    assetSha256: z.string().min(1).max(128),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("transition_promotion_state"),
    assetSha256: z.string().min(1).max(128),
    nextState: PromotionStateSchema,
    r2Key: z.string().min(1).optional(),
    errorMessage: z.string().optional(),
  }),
  z.object({
    ...ReqBase,
    type: z.literal("sync_push"),
    resolutions: z.record(z.string().min(1).max(256), ConflictResolutionSchema).optional(),
    orphanPolicyCode: z.number().int().min(0).max(1).optional(),
  }),
]);

export type StorageWorkerRequest = z.infer<typeof StorageWorkerRequestSchema>;

export type StorageWorkerResponse =
  | {
      readonly ok: true;
      readonly requestId: string;
      readonly payload: unknown;
    }
  | {
      readonly ok: false;
      readonly requestId: string;
      readonly error: {
        readonly code: StorageErrorCode;
        readonly message: string;
      };
    };

export interface HandledWorkerMessage {
  readonly response: StorageWorkerResponse;
  readonly transfer: Transferable[];
}

/**
 * Returns an `ArrayBuffer` exclusively owned by `bytes` suitable for `postMessage` transfer.
 * Copies into a fresh `ArrayBuffer` if `bytes` is a subarray view or backed by `SharedArrayBuffer`
 * so WASM linear memory and shared slabs are NEVER detached.
 */
export function toOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  if (
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength
  ) {
    return bytes.buffer;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}
