import {
  clipId,
  createDefaultTransform,
  durationFlicks,
  MediaKind,
  nonNegativeFlicks,
  OrphanAnchorPolicy,
  type TimelineOp,
} from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { rebaseOnConflict } from "../../src/sync/conflict-rebase";
import type {
  ISyncTransport,
  LocalPendingTx,
  RemoteTxDelta,
  SyncPushResponse,
} from "../../src/sync/rebase-types";
import { ProjectSyncClient } from "../../src/sync/sync-client";
import { validateProjectId } from "../../src/types";
import {
  makeBaseSimKernel,
  makeSimTx,
  SEC,
  SIM_SHA,
  type SimRebaseKernel,
  T_MAIN,
  T_OV,
} from "../helpers/sim-rebase-kernel";

describe("Conflict rebase edge guards & multi-409 sync client invariants", () => {
  it("supports multiple local ops on a resurrected clip and rejects mismatched clipSpec.clipId/trackId", () => {
    const base = makeBaseSimKernel();
    const remoteDel: TimelineOp = {
      op: "ripple_delete",
      clipId: clipId("c2"),
      orphanPolicy: OrphanAnchorPolicy.CascadeDelete,
    };
    const remoteDeltas: RemoteTxDelta[] = [
      {
        rev: 2,
        txId: "r_del",
        ops: [remoteDel],
        envelopeCbor: new TextEncoder().encode(JSON.stringify({ rev: 2, op: remoteDel })),
      },
    ];
    const op1: TimelineOp = { op: "set_caption_text", clipId: clipId("o1"), text: "v1" };
    const op2: TimelineOp = { op: "set_caption_text", clipId: clipId("o1"), text: "v2" };
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_multi_o1", 1, [op1, op2]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { o1: nonNegativeFlicks(7 * SEC) },
      },
    ];

    // Mismatched clipSpec.clipId must fail closed with SYNC_CONFLICT.
    expect(() =>
      rebaseOnConflict({
        baseKernelAtExpectedRev: base,
        expectedRev: 1,
        remoteDeltas,
        pendingLocalTxs: pending,
        resolutions: {
          o1: {
            action: "resurrect_local",
            targetTrackId: T_OV,
            clipSpec: {
              clipId: clipId("wrong_id"),
              trackId: T_OV,
              mediaKind: MediaKind.Caption,
              startFlicks: nonNegativeFlicks(0),
              durationFlicks: durationFlicks(1 * SEC),
              sourceInFlicks: nonNegativeFlicks(0),
              speedMultiplier: 1,
            },
          },
        },
      }),
    ).toThrow(/clipSpec mismatch/i);

    // Valid resurrection replays BOTH local ops onto resurrected o1 cleanly!
    const res = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: pending,
      resolutions: {
        o1: {
          action: "resurrect_local",
          targetTrackId: T_OV,
          clipSpec: {
            clipId: clipId("o1"),
            trackId: T_OV,
            mediaKind: MediaKind.Caption,
            startFlicks: nonNegativeFlicks(0),
            durationFlicks: durationFlicks(1 * SEC),
            sourceInFlicks: nonNegativeFlicks(0),
            speedMultiplier: 1,
            transform: createDefaultTransform(),
          },
        },
      },
    });
    expect(res.status).toBe("rebased");
    if (res.status === "rebased") {
      const sim = res.rebasedKernel as SimRebaseKernel;
      expect(sim.overlayClips.find((c) => c.id === "o1")?.text).toBe("v2");
    }
  });

  it("does not emit spurious deleted_on_remote for a locally created clip after an earlier conflict", () => {
    const base = makeBaseSimKernel();
    const remoteTrim: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(3 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const remoteDeltas: RemoteTxDelta[] = [
      {
        rev: 2,
        txId: "r_trim",
        ops: [remoteTrim],
        envelopeCbor: new TextEncoder().encode(JSON.stringify({ rev: 2, op: remoteTrim })),
      },
    ];
    const localConflictingTrim: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(5 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const localAdd: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("local_new"),
        trackId: T_OV,
        mediaKind: MediaKind.Caption,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(1 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    const localEditNew: TimelineOp = {
      op: "set_caption_text",
      clipId: clipId("local_new"),
      text: "fresh",
    };
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_mixed", 1, [localConflictingTrim, localAdd, localEditNew]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c2: nonNegativeFlicks(4 * SEC) },
      },
    ];
    const res = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: pending,
    });
    expect(res.status).toBe("conflicts_detected");
    if (res.status === "conflicts_detected") {
      expect(res.conflicts).toHaveLength(1);
      expect(res.conflicts[0]?.clipId).toBe("c2");
    }
  });

  it("accumulates remote deltas across consecutive 409 retries and rejects non-advancing/empty 409 deltas", async () => {
    const base = makeBaseSimKernel();
    const remoteTrimC2: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(3 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const remoteAddR2: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("r2"),
        trackId: T_MAIN,
        mediaKind: MediaKind.Video,
        assetSha256: SIM_SHA,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(2 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    const localTrimC2: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(5 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const localTrimC1: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(2 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_both", 1, [localTrimC2, localTrimC1]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(4 * SEC) },
      },
    ];

    let attempt = 0;
    const two409Transport: ISyncTransport = {
      async pushTransactions({ expectedRev }): Promise<SyncPushResponse> {
        attempt += 1;
        if (attempt === 1) {
          return {
            status: 409,
            serverRev: 2,
            remoteDeltas: [
              {
                rev: 2,
                txId: "r_1",
                ops: [remoteTrimC2],
                envelopeCbor: new TextEncoder().encode(
                  JSON.stringify({ rev: 2, op: remoteTrimC2 }),
                ),
              },
            ],
          };
        }
        if (attempt === 2) {
          return {
            status: 409,
            serverRev: 3,
            remoteDeltas: [
              {
                rev: 3,
                txId: "r_2",
                ops: [remoteAddR2],
                envelopeCbor: new TextEncoder().encode(
                  JSON.stringify({ rev: 3, op: remoteAddR2, insertAtFront: true }),
                ),
              },
            ],
          };
        }
        return { status: 200, serverRev: expectedRev + 1, docHashHex: "e".repeat(64) };
      },
      async fetchDeltasSince() {
        return [];
      },
    };

    const client = new ProjectSyncClient(two409Transport);
    const out = await client.syncPending({
      projectId: validateProjectId("proj_multi_409"),
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      pendingLocalTxs: pending,
      resolutions: { c2: { action: "keep_remote" } },
    });
    expect(out.status).toBe("rebased_and_pushed");
    if (out.status === "rebased_and_pushed") {
      const sim = out.rebasedKernel as SimRebaseKernel;
      // c2 kept remote (3s), c1 kept local (2s), r2 inserted at front (2s) -> c2 starts at 4s!
      expect(sim.mainClips.find((c) => c.id === "c2")?.durationFlicks).toBe(3 * SEC);
      expect(sim.mainClips.find((c) => c.id === "c1")?.durationFlicks).toBe(2 * SEC);
      expect(sim.getClipStartFlicks("c2")).toBe(4 * SEC);
    }

    // Empty / non-advancing 409 deltas must fail closed with SYNC_PROTOCOL_ERROR.
    const badTransport: ISyncTransport = {
      async pushTransactions() {
        return { status: 409, serverRev: 1, remoteDeltas: [] };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    await expect(
      new ProjectSyncClient(badTransport).syncPending({
        projectId: validateProjectId("proj_bad_409"),
        baseKernelAtExpectedRev: base,
        expectedRev: 1,
        pendingLocalTxs: pending,
      }),
    ).rejects.toMatchObject({ code: "SYNC_PROTOCOL_ERROR" });

    // Malformed remote delta ops (e.g. ops: [null]) must fail closed at Zod trust boundary with SYNC_PROTOCOL_ERROR!
    const malformedOpsTransport: ISyncTransport = {
      async pushTransactions() {
        return {
          status: 409,
          serverRev: 2,
          remoteDeltas: [
            {
              rev: 2,
              txId: "r_malformed",
              ops: [null as unknown as TimelineOp],
              envelopeCbor: new Uint8Array([0xa0]),
            },
          ],
        };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    await expect(
      new ProjectSyncClient(malformedOpsTransport).syncPending({
        projectId: validateProjectId("proj_bad_ops"),
        baseKernelAtExpectedRev: base,
        expectedRev: 1,
        pendingLocalTxs: pending,
      }),
    ).rejects.toMatchObject({ code: "SYNC_PROTOCOL_ERROR" });
  });
});
