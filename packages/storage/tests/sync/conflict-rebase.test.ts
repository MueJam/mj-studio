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

describe("HTTP 409 Conflict clip_id operational rebase & CAS sync client", () => {
  it("rejects dirty active kernel whose rev != expectedRev", () => {
    const dirty = makeBaseSimKernel();
    dirty.rev = 3;
    expect(() =>
      rebaseOnConflict({
        baseKernelAtExpectedRev: dirty,
        expectedRev: 1,
        remoteDeltas: [],
        pendingLocalTxs: [],
      }),
    ).toThrow(/expectedRev/i);
  });

  it("rebases multi-tx shifted Main clip edits strictly by clipId and re-evaluates Eq. 3 anchors", () => {
    const base = makeBaseSimKernel();
    const remoteOp: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("r0"),
        trackId: T_MAIN,
        mediaKind: MediaKind.Video,
        assetSha256: SIM_SHA,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(10 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    const remoteDeltas: RemoteTxDelta[] = [
      {
        rev: 2,
        txId: "remote_1",
        ops: [remoteOp],
        envelopeCbor: new TextEncoder().encode(
          JSON.stringify({ rev: 2, op: remoteOp, insertAtFront: true }),
        ),
      },
    ];

    // tx1 trims c1 (4s -> 6s, shifting c2 locally to 6s); tx2 splits c2 at local 8s (offset = 2s).
    const tx1Op: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c1"),
      startFlicks: nonNegativeFlicks(0),
      durationFlicks: durationFlicks(6 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const tx2Op: TimelineOp = {
      op: "split_clip",
      clipId: clipId("c2"),
      splitAtFlicks: nonNegativeFlicks(8 * SEC),
      rightClipId: clipId("c2_right"),
    };
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_1", 1, [tx1Op]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(4 * SEC) },
      },
      {
        tx: makeSimTx("loc_2", 2, [tx2Op]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(6 * SEC) },
      },
    ];

    const res = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: pending,
    });
    expect(res.status).toBe("rebased");
    if (res.status !== "rebased") return;
    const finalSim = res.rebasedKernel as SimRebaseKernel;
    expect(finalSim.getClipStartFlicks("r0")).toBe(0);
    expect(finalSim.getClipStartFlicks("c1")).toBe(10 * SEC);
    expect(finalSim.getClipStartFlicks("c2")).toBe(16 * SEC);
    expect(finalSim.getClipStartFlicks("c2_right")).toBe(18 * SEC);
    expect(finalSim.getClipStartFlicks("o1")).toBe(19 * SEC);
    expect(finalSim.reconcileCallCount).toBeGreaterThan(0);
  });

  it("detects CascadeDelete remote orphans via !hasClip() and enforces resurrect_local vs bare keep_local", () => {
    const base = makeBaseSimKernel();
    const remoteDel: TimelineOp = {
      op: "ripple_delete",
      clipId: clipId("c2"),
      orphanPolicy: OrphanAnchorPolicy.CascadeDelete,
    };
    const remoteDeltas: RemoteTxDelta[] = [
      {
        rev: 2,
        txId: "remote_del",
        ops: [remoteDel],
        envelopeCbor: new TextEncoder().encode(JSON.stringify({ rev: 2, op: remoteDel })),
      },
    ];
    const localEditO1: TimelineOp = {
      op: "set_caption_text",
      clipId: clipId("o1"),
      text: "Updated subtitle",
    };
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_o1", 1, [localEditO1]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { o1: nonNegativeFlicks(7 * SEC) },
      },
    ];

    const detected = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: pending,
    });
    expect(detected.status).toBe("conflicts_detected");
    if (detected.status !== "conflicts_detected") return;
    expect(detected.conflicts[0]?.reason).toBe("deleted_on_remote");
    expect(detected.conflicts[0]?.clipId).toBe("o1");
    expect(detected.neverDiscardedLocalTxs).toHaveLength(1);

    expect(() =>
      rebaseOnConflict({
        baseKernelAtExpectedRev: base,
        expectedRev: 1,
        remoteDeltas,
        pendingLocalTxs: pending,
        resolutions: { o1: { action: "keep_local" } },
      }),
    ).toThrow(/deleted_on_remote/i);

    const resurrected = rebaseOnConflict({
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
    expect(resurrected.status).toBe("rebased");
    if (resurrected.status === "rebased") {
      expect(resurrected.rebasedKernel.hasClip(clipId("o1"))).toBe(true);
    }
  });

  it("surfaces 2-way diff on identical-clipId concurrent edit and bounds CAS 409 retries to 3", async () => {
    const base = makeBaseSimKernel();
    const remoteTrim: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(3 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const localTrim: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(5 * SEC),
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
    const pending: LocalPendingTx[] = [
      {
        tx: makeSimTx("l_trim", 1, [localTrim]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c2: nonNegativeFlicks(4 * SEC) },
      },
    ];

    const diff = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: pending,
    });
    expect(diff.status).toBe("conflicts_detected");
    if (diff.status === "conflicts_detected") {
      expect(diff.conflicts[0]?.reason).toBe("concurrent_clip_edit");
      expect(diff.conflicts[0]?.remoteOpsForClip).toHaveLength(1);
    }

    let pushCalls = 0;
    const always409Transport: ISyncTransport = {
      async pushTransactions({ expectedRev }): Promise<SyncPushResponse> {
        pushCalls += 1;
        const rOp: TimelineOp = {
          op: "add_clip",
          clip: {
            clipId: clipId(`r_${pushCalls}`),
            trackId: T_MAIN,
            mediaKind: MediaKind.Video,
            assetSha256: SIM_SHA,
            startFlicks: nonNegativeFlicks(0),
            durationFlicks: durationFlicks(1 * SEC),
            sourceInFlicks: nonNegativeFlicks(0),
            speedMultiplier: 1,
          },
        };
        return {
          status: 409,
          serverRev: expectedRev + 1,
          remoteDeltas: [
            {
              rev: expectedRev + 1,
              txId: `remote_${pushCalls}`,
              ops: [rOp],
              envelopeCbor: new TextEncoder().encode(
                JSON.stringify({ rev: expectedRev + 1, op: rOp, insertAtFront: true }),
              ),
            },
          ],
        };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    const client = new ProjectSyncClient(always409Transport);
    await expect(
      client.syncPending({
        projectId: validateProjectId("proj_409_cap"),
        baseKernelAtExpectedRev: base,
        expectedRev: 1,
        pendingLocalTxs: pending,
      }),
    ).rejects.toMatchObject({ code: "SYNC_CONFLICT" });
    expect(pushCalls).toBe(3);
  });

  it("tracks intra-transaction magnetic shifts via localShadow and converges without empty push when all ops resolve keep_remote", async () => {
    const base = makeBaseSimKernel();
    const remoteAdd: TimelineOp = {
      op: "add_clip",
      clip: {
        clipId: clipId("r_head"),
        trackId: T_MAIN,
        mediaKind: MediaKind.Video,
        assetSha256: SIM_SHA,
        startFlicks: nonNegativeFlicks(0),
        durationFlicks: durationFlicks(10 * SEC),
        sourceInFlicks: nonNegativeFlicks(0),
        speedMultiplier: 1,
      },
    };
    const remoteDeltas: RemoteTxDelta[] = [
      {
        rev: 2,
        txId: "r_head_tx",
        ops: [remoteAdd],
        envelopeCbor: new TextEncoder().encode(
          JSON.stringify({ rev: 2, op: remoteAdd, insertAtFront: true }),
        ),
      },
    ];
    // Single Transaction with TWO ops: op1 shifts c2 from 4s -> 6s; op2 splits c2 at local 8s (offset 2s).
    const multiOpTx: LocalPendingTx[] = [
      {
        tx: makeSimTx("loc_single_multi", 1, [
          {
            op: "trim_clip",
            clipId: clipId("c1"),
            startFlicks: nonNegativeFlicks(0),
            durationFlicks: durationFlicks(6 * SEC),
            sourceInFlicks: nonNegativeFlicks(0),
          },
          {
            op: "split_clip",
            clipId: clipId("c2"),
            splitAtFlicks: nonNegativeFlicks(8 * SEC),
            rightClipId: clipId("c2_r"),
          },
        ]),
        envelopeCbor: new Uint8Array([0xa0]),
        preTxClipStartFlicks: { c1: nonNegativeFlicks(0), c2: nonNegativeFlicks(4 * SEC) },
      },
    ];
    const rebased = rebaseOnConflict({
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      remoteDeltas,
      pendingLocalTxs: multiOpTx,
    });
    expect(rebased.status).toBe("rebased");
    if (rebased.status === "rebased") {
      expect(rebased.rebasedKernel.getClipStartFlicks(clipId("c2"))).toBe(16 * SEC);
      expect(rebased.rebasedKernel.getClipStartFlicks(clipId("c2_r"))).toBe(18 * SEC);
    }

    // All-keep_remote 409 resolution converges immediately without issuing an empty pushTransactions.
    let pushCalls = 0;
    const remoteTrimC2: TimelineOp = {
      op: "trim_clip",
      clipId: clipId("c2"),
      startFlicks: nonNegativeFlicks(4 * SEC),
      durationFlicks: durationFlicks(3 * SEC),
      sourceInFlicks: nonNegativeFlicks(0),
    };
    const keepRemoteTransport: ISyncTransport = {
      async pushTransactions() {
        pushCalls += 1;
        return {
          status: 409,
          serverRev: 2,
          remoteDeltas: [
            {
              rev: 2,
              txId: "r_trim_only",
              ops: [remoteTrimC2],
              envelopeCbor: new TextEncoder().encode(JSON.stringify({ rev: 2, op: remoteTrimC2 })),
            },
          ],
        };
      },
      async fetchDeltasSince() {
        return [];
      },
    };
    const out = await new ProjectSyncClient(keepRemoteTransport).syncPending({
      projectId: validateProjectId("proj_keep_remote_empty"),
      baseKernelAtExpectedRev: base,
      expectedRev: 1,
      pendingLocalTxs: [
        {
          tx: makeSimTx("loc_c2_only", 1, [
            {
              op: "trim_clip",
              clipId: clipId("c2"),
              startFlicks: nonNegativeFlicks(4 * SEC),
              durationFlicks: durationFlicks(5 * SEC),
              sourceInFlicks: nonNegativeFlicks(0),
            },
          ]),
          envelopeCbor: new Uint8Array([0xa0]),
          preTxClipStartFlicks: { c2: nonNegativeFlicks(4 * SEC) },
        },
      ],
      resolutions: { c2: { action: "keep_remote" } },
    });
    expect(pushCalls).toBe(1);
    expect(out.status).toBe("rebased_and_pushed");
    if (out.status === "rebased_and_pushed") {
      expect(out.serverRev).toBe(2);
      expect(out.rebasedEnvelopes).toHaveLength(0);
    }
  });
});
