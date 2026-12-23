import { z } from "zod";
import { SANDBOX_ERROR_CODES } from "./errors";
import { MAX_REQUEST_ID_CHARS } from "./limits";
import type { SandboxReadSnapshot } from "./snapshot-schema";
import { sandboxReadSnapshotSchema } from "./snapshot-schema";

const requestIdSchema = z.string().min(1).max(MAX_REQUEST_ID_CHARS);
const cborSchema = z.instanceof(Uint8Array);

export const sandboxMetricsSchema = z
  .object({
    startupMs: z.number().finite().nonnegative(),
    stripMs: z.number().finite().nonnegative(),
    execMs: z.number().finite().nonnegative(),
    memoryUsedBytes: z.number().finite().nonnegative(),
  })
  .strict();

export const serializedSandboxErrorSchema = z
  .object({
    code: z.enum(SANDBOX_ERROR_CODES),
    message: z.string().min(1).max(512),
    line: z.number().int().positive().optional(),
    column: z.number().int().positive().optional(),
  })
  .strict();

export interface SandboxSyncSnapshotRequest {
  readonly type: "sync-snapshot";
  readonly requestId: string;
  readonly snapshotCbor: Uint8Array;
}

export interface SandboxSyncWalRequest {
  readonly type: "sync-wal";
  readonly requestId: string;
  readonly walEnvelopeCbor: Uint8Array;
}

export interface SandboxExecuteRequest {
  readonly type: "execute";
  readonly requestId: string;
  readonly code: string;
  readonly snapshot: SandboxReadSnapshot;
}

export interface SandboxDisposeRequest {
  readonly type: "dispose";
}

export type SandboxWorkerRequest =
  | SandboxSyncSnapshotRequest
  | SandboxSyncWalRequest
  | SandboxExecuteRequest
  | SandboxDisposeRequest;

const rawWorkerRequestSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("sync-snapshot"),
      requestId: requestIdSchema,
      snapshotCbor: cborSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("sync-wal"),
      requestId: requestIdSchema,
      walEnvelopeCbor: cborSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal("execute"),
      requestId: requestIdSchema,
      code: z.string(),
      snapshot: sandboxReadSnapshotSchema,
    })
    .strict(),
  z.object({ type: z.literal("dispose") }).strict(),
]);

export const sandboxWorkerRequestSchema = rawWorkerRequestSchema.transform(
  (value) => value as unknown as SandboxWorkerRequest,
);

const syncAckResponseSchema = z
  .object({
    type: z.literal("sync-ack"),
    requestId: requestIdSchema,
    snapshotRev: z.number().int().nonnegative(),
    docHashHex: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();

const resultResponseSchema = z
  .object({
    type: z.literal("result"),
    requestId: requestIdSchema,
    bundle: z.unknown(),
    metrics: sandboxMetricsSchema,
  })
  .strict();

const errorResponseSchema = z
  .object({
    type: z.literal("error"),
    requestId: requestIdSchema,
    error: serializedSandboxErrorSchema,
  })
  .strict();

export const sandboxWorkerResponseSchema = z.union([
  z.object({ type: z.literal("ready") }).strict(),
  z.object({ type: z.literal("disposed") }).strict(),
  syncAckResponseSchema,
  resultResponseSchema,
  errorResponseSchema,
]);

export type SandboxWorkerResponse = z.infer<typeof sandboxWorkerResponseSchema>;
export type SandboxWorkerSyncAckResponse = z.infer<typeof syncAckResponseSchema>;
export type SandboxWorkerResultResponse = z.infer<typeof resultResponseSchema>;
export type SandboxWorkerErrorResponse = z.infer<typeof errorResponseSchema>;
export type SandboxErrorWire = z.infer<typeof serializedSandboxErrorSchema>;
export type SandboxMetricsWire = z.infer<typeof sandboxMetricsSchema>;

export function extractRequestId(raw: unknown): string {
  if (raw !== null && typeof raw === "object" && "requestId" in raw) {
    const value = (raw as { requestId?: unknown }).requestId;
    if (typeof value === "string" && value.length > 0 && value.length <= MAX_REQUEST_ID_CHARS) {
      return value;
    }
  }
  return "unknown";
}
