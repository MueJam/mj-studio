import { z } from "zod";
import { StorageError } from "../errors";
import { MAX_CBOR_ENVELOPE_BYTES, type ProjectId } from "../types";
import { TimelineOpSchema } from "../worker/protocol-schemas";
import { rebaseOnConflict } from "./conflict-rebase";
import {
  type ConflictResolutionMap,
  type IKernelRebaseBridge,
  type ISyncTransport,
  type LocalPendingTx,
  MAX_REBASE_ATTEMPTS,
  type RemoteTxDelta,
  type SyncOutcome,
  type SyncPushResponse,
} from "./rebase-types";

const Uint8ArraySchema = z
  .instanceof(Uint8Array)
  .refine((b) => b.byteLength <= MAX_CBOR_ENVELOPE_BYTES, {
    message: "CBOR payload exceeds 16 MiB cap.",
  });

const RemoteTxDeltaSchema = z.object({
  rev: z.number().int().positive().safe(),
  txId: z.string().min(1).max(128),
  envelopeCbor: Uint8ArraySchema,
  ops: z.array(TimelineOpSchema).max(2_048),
});

const SyncPushResponseSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal(200),
    serverRev: z.number().int().nonnegative().safe(),
    docHashHex: z.string().regex(/^[0-9a-f]{64}$/i),
  }),
  z.object({
    status: z.literal(409),
    serverRev: z.number().int().nonnegative().safe(),
    remoteDeltas: z.array(RemoteTxDeltaSchema).optional(),
  }),
]);

function validatePushResponse(raw: unknown): SyncPushResponse {
  const parsed = SyncPushResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new StorageError("SYNC_PROTOCOL_ERROR", "Malformed CAS sync push response.");
  }
  return parsed.data as unknown as SyncPushResponse;
}

function validateRemoteDeltas(raw: unknown): readonly RemoteTxDelta[] {
  const parsed = z.array(RemoteTxDeltaSchema).safeParse(raw);
  if (!parsed.success) {
    throw new StorageError("SYNC_PROTOCOL_ERROR", "Malformed remote delta payload.");
  }
  return parsed.data as unknown as readonly RemoteTxDelta[];
}

export interface SyncPendingParams {
  readonly projectId: ProjectId;
  readonly baseKernelAtExpectedRev: IKernelRebaseBridge;
  readonly expectedRev: number;
  readonly pendingLocalTxs: readonly LocalPendingTx[];
  readonly resolutions?: ConflictResolutionMap | undefined;
  readonly orphanPolicyCode?: number | undefined;
}

/**
 * Optimistic CAS sync client with bounded `MAX_REBASE_ATTEMPTS = 3` HTTP `409 Conflict`
 * `clip_id` operational rebase (`REQ-DATA-04`).
 */
export class ProjectSyncClient {
  constructor(private readonly transport: ISyncTransport) {}

  private async resolveRemoteDeltas(
    projectId: ProjectId,
    sinceRev: number,
    serverRev: number,
    embedded: readonly RemoteTxDelta[] | undefined,
  ): Promise<readonly RemoteTxDelta[]> {
    const raw =
      embedded !== undefined
        ? embedded
        : await this.transport.fetchDeltasSince({ projectId, sinceRev });
    const deltas = validateRemoteDeltas(raw);
    const lastDelta = deltas[deltas.length - 1];
    if (serverRev <= sinceRev || lastDelta === undefined || lastDelta.rev !== serverRev) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `HTTP 409 remoteDeltas must advance rev from ${sinceRev} to serverRev ${serverRev}.`,
      );
    }
    return deltas;
  }

  private buildSuccessOutcome(
    response: Extract<SyncPushResponse, { readonly status: 200 }>,
    envelopesToPush: readonly Uint8Array[],
    lastRebasedKernel: IKernelRebaseBridge | undefined,
  ): SyncOutcome {
    if (lastRebasedKernel !== undefined) {
      return {
        status: "rebased_and_pushed",
        serverRev: response.serverRev,
        docHashHex: response.docHashHex,
        rebasedEnvelopes: envelopesToPush,
        rebasedKernel: lastRebasedKernel,
      };
    }
    return {
      status: "synced",
      serverRev: response.serverRev,
      docHashHex: response.docHashHex,
    };
  }

  async syncPending(params: SyncPendingParams): Promise<SyncOutcome> {
    if (params.pendingLocalTxs.length === 0) {
      return {
        status: "synced",
        serverRev: params.expectedRev,
        docHashHex: params.baseKernelAtExpectedRev.docHashHex(),
      };
    }

    // Accumulate all remote deltas across 409 retries and rebase from the original clean base
    // so earlier keep_remote / resurrect_local resolutions are never clobbered on attempt 2+.
    const accumulatedRemoteDeltas: RemoteTxDelta[] = [];
    let currentExpectedRev = params.expectedRev;
    let envelopesToPush: readonly Uint8Array[] = params.pendingLocalTxs.map((t) => t.envelopeCbor);
    let lastRebasedKernel: IKernelRebaseBridge | undefined;

    for (let attempt = 0; attempt < MAX_REBASE_ATTEMPTS; attempt += 1) {
      const response = validatePushResponse(
        await this.transport.pushTransactions({
          projectId: params.projectId,
          expectedRev: currentExpectedRev,
          envelopes: envelopesToPush,
        }),
      );
      if (response.status === 200) {
        return this.buildSuccessOutcome(response, envelopesToPush, lastRebasedKernel);
      }

      const newDeltas = await this.resolveRemoteDeltas(
        params.projectId,
        currentExpectedRev,
        response.serverRev,
        response.remoteDeltas,
      );
      accumulatedRemoteDeltas.push(...newDeltas);
      const rebase = rebaseOnConflict({
        baseKernelAtExpectedRev: params.baseKernelAtExpectedRev,
        expectedRev: params.expectedRev,
        remoteDeltas: accumulatedRemoteDeltas,
        pendingLocalTxs: params.pendingLocalTxs,
        resolutions: params.resolutions,
        orphanPolicyCode: params.orphanPolicyCode,
      });
      if (rebase.status === "conflicts_detected") {
        return rebase;
      }
      if (rebase.rebasedEnvelopes.length === 0) {
        return {
          status: "rebased_and_pushed",
          serverRev: rebase.baseRev,
          docHashHex: rebase.newDocHashHex,
          rebasedEnvelopes: [],
          rebasedKernel: rebase.rebasedKernel,
        };
      }
      currentExpectedRev = rebase.baseRev;
      envelopesToPush = rebase.rebasedEnvelopes;
      lastRebasedKernel = rebase.rebasedKernel;
    }

    throw new StorageError(
      "SYNC_CONFLICT",
      `Sync exceeded MAX_REBASE_ATTEMPTS (${MAX_REBASE_ATTEMPTS}) consecutive HTTP 409 conflicts.`,
    );
  }
}
