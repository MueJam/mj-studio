import { secondsToFlicks } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import {
  createWasmKernelSliceAdapter,
  createWasmKernelSliceFactory,
  KernelSliceSync,
  type WasmTimelineKernelConstructor,
  type WasmTimelineKernelLike,
} from "../../src/runtime/kernel-slice";
import { MAX_SNAPSHOT_CBOR_BYTES, MAX_WAL_BYTES } from "../../src/runtime/limits";
import {
  encodeFakeSnapshot,
  encodeFakeWal,
  type FakeKernelDisposeTracker,
  FakeKernelSlice,
  FakeKernelSliceFactory,
  type FakeKernelState,
  makeKernelState,
} from "./helpers";

function captureSandboxError(action: () => unknown): SandboxError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SandboxError);
    return error as SandboxError;
  }
  throw new Error("expected SandboxError");
}

function setupTracker(): FakeKernelDisposeTracker {
  return { disposedCount: 0 };
}

describe("KernelSliceSync local WAL-synced slice", () => {
  it("exposes canonical metadata and isolates each fork from the canonical slice", () => {
    const tracker = setupTracker();
    const state = makeKernelState({ rev: 3 });
    const canonical = new FakeKernelSlice(state, tracker);
    const sync = new KernelSliceSync({
      initial: canonical,
      factory: new FakeKernelSliceFactory(tracker),
    });

    expect(sync.metadata).toEqual({
      snapshotRev: 3,
      docHashHex: state.hash,
      durationFlicks: secondsToFlicks(10),
      trackCount: 2,
      totalItemCount: 1,
    });

    const fork = sync.fork();
    expect(fork.metadata.snapshotRev).toBe(3);
    const nextState = makeKernelState({ rev: 4, hash: "d".repeat(64) });
    fork.slice.replayWalEnvelopeCbor(encodeFakeWal(state, nextState));
    expect(fork.slice.snapshotRev()).toBe(4);
    expect(sync.metadata.snapshotRev).toBe(3);
    fork.slice.dispose?.();
    expect(tracker.disposedCount).toBe(1);

    sync.dispose();
    sync.dispose();
    expect(tracker.disposedCount).toBe(2);
    expect(captureSandboxError(() => sync.metadata).code).toBe("invalid_state");
    expect(captureSandboxError(() => sync.fork()).code).toBe("invalid_state");
    expect(
      captureSandboxError(() => sync.syncWalEnvelopeCbor(encodeFakeWal(state, nextState))).code,
    ).toBe("invalid_state");
  });

  it("syncs WAL envelopes atomically and leaves canonical state untouched on mismatch", () => {
    const tracker = setupTracker();
    const initial = makeKernelState({ rev: 3, hash: "c".repeat(64) });
    const sync = new KernelSliceSync({
      initial: new FakeKernelSlice(initial, tracker),
      factory: new FakeKernelSliceFactory(tracker),
    });

    const next = makeKernelState({
      rev: 4,
      hash: "d".repeat(64),
      durationFlicks: secondsToFlicks(12),
      trackCount: 3,
      totalItemCount: 5,
    });
    const updated = sync.syncWalEnvelopeCbor(encodeFakeWal(initial, next));
    expect(updated).toEqual({
      snapshotRev: 4,
      docHashHex: "d".repeat(64),
      durationFlicks: secondsToFlicks(12),
      trackCount: 3,
      totalItemCount: 5,
    });
    expect(sync.metadata).toEqual(updated);
    expect(tracker.disposedCount).toBe(1);

    const beforeBadWal = sync.metadata;
    const badWal = encodeFakeWal(next, makeKernelState({ rev: 5 }), { baseRev: 999 });
    const walError = captureSandboxError(() => sync.syncWalEnvelopeCbor(badWal));
    expect(walError.code).toBe("invalid_state");
    expect(sync.metadata).toEqual(beforeBadWal);

    const corruptError = captureSandboxError(() =>
      sync.syncWalEnvelopeCbor(new TextEncoder().encode("{corrupt")),
    );
    expect(corruptError.code).toBe("invalid_state");
    expect(sync.metadata).toEqual(beforeBadWal);

    const oversized = captureSandboxError(() =>
      sync.syncWalEnvelopeCbor(new Uint8Array(MAX_WAL_BYTES + 1)),
    );
    expect(oversized.code).toBe("limit_exceeded");
    expect(sync.metadata).toEqual(beforeBadWal);
  });

  it("syncs snapshots atomically, enforces CBOR caps, and requires a factory", () => {
    const tracker = setupTracker();
    const sync = new KernelSliceSync({
      initial: new FakeKernelSlice(makeKernelState(), tracker),
      factory: new FakeKernelSliceFactory(tracker),
    });
    const snapshot = makeKernelState({ rev: 8, hash: "e".repeat(64), trackCount: 7 });
    const ack = sync.syncSnapshotCbor(encodeFakeSnapshot(snapshot));
    expect(ack.snapshotRev).toBe(8);
    expect(sync.metadata.docHashHex).toBe("e".repeat(64));
    expect(sync.metadata.trackCount).toBe(7);

    const beforeBadSnapshot = sync.metadata;
    const badSnapshot = captureSandboxError(() =>
      sync.syncSnapshotCbor(new TextEncoder().encode(JSON.stringify({ rev: "nope" }))),
    );
    expect(badSnapshot.code).toBe("invalid_state");
    expect(sync.metadata).toEqual(beforeBadSnapshot);

    const oversized = captureSandboxError(() =>
      sync.syncSnapshotCbor(new Uint8Array(MAX_SNAPSHOT_CBOR_BYTES + 1)),
    );
    expect(oversized.code).toBe("limit_exceeded");
    expect(captureSandboxError(() => sync.syncSnapshotCbor("not-bytes" as never)).code).toBe(
      "invalid_request",
    );

    const noFactory = new KernelSliceSync({
      initial: new FakeKernelSlice(makeKernelState(), tracker),
    });
    expect(
      captureSandboxError(() => noFactory.syncSnapshotCbor(encodeFakeSnapshot(snapshot))).code,
    ).toBe("invalid_state");
    expect(captureSandboxError(() => new KernelSliceSync({})).code).toBe("invalid_request");
  });

  it("adapts the T-008 WasmTimelineKernel snake_case ABI and disposes via free()", () => {
    class FakeWasmKernel implements WasmTimelineKernelLike {
      private state: FakeKernelState;
      freed = false;

      constructor(
        _widthPx = 1920,
        _heightPx = 1080,
        _fpsNum = 30,
        _fpsDen = 1,
        _colorSpaceCode = 0,
        _audioSampleRateHz = 48_000,
        state: FakeKernelState = makeKernelState(),
      ) {
        this.state = { ...state };
      }

      static from_snapshot_cbor(bytes: Uint8Array): FakeWasmKernel {
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as FakeKernelState;
        if (typeof parsed.rev !== "number" || typeof parsed.hash !== "string") {
          throw new Error("invalid snapshot");
        }
        return new FakeWasmKernel(1920, 1080, 30, 1, 0, 48_000, makeKernelState(parsed));
      }

      fork_slice(): FakeWasmKernel {
        return new FakeWasmKernel(1920, 1080, 30, 1, 0, 48_000, this.state);
      }

      replay_wal_envelope_cbor(bytes: Uint8Array): string {
        const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
          baseRev?: number;
          next?: FakeKernelState;
        };
        if (parsed.baseRev !== this.state.rev || parsed.next === undefined) {
          throw new Error("WAL mismatch");
        }
        this.state = { ...parsed.next };
        return this.state.hash;
      }

      snapshot_rev(): number {
        return this.state.rev;
      }

      doc_hash_hex(): string {
        return this.state.hash;
      }

      duration_flicks(): number {
        return this.state.durationFlicks;
      }

      track_count(): number {
        return this.state.trackCount;
      }

      total_item_count(): number {
        return this.state.totalItemCount;
      }

      free(): void {
        this.freed = true;
      }
    }

    const kernelConstructor: WasmTimelineKernelConstructor = FakeWasmKernel;
    const factory = createWasmKernelSliceFactory(kernelConstructor);
    const state = makeKernelState({ rev: 6, hash: "f".repeat(64) });
    const slice = factory.fromSnapshotCbor(encodeFakeSnapshot(state));
    expect(slice.snapshotRev()).toBe(6);
    expect(slice.docHashHex()).toBe("f".repeat(64));

    const forked = slice.forkSlice();
    expect(forked.snapshotRev()).toBe(6);
    forked.replayWalEnvelopeCbor(
      encodeFakeWal(state, makeKernelState({ rev: 7, hash: "1".repeat(64) })),
    );
    expect(forked.snapshotRev()).toBe(7);
    expect(slice.snapshotRev()).toBe(6);

    const direct = new FakeWasmKernel(0, 0, 30, 1, 0, 48_000, state);
    const adapter = createWasmKernelSliceAdapter(direct);
    expect(adapter.durationFlicks()).toBe(secondsToFlicks(10));
    expect(adapter.trackCount()).toBe(2);
    expect(adapter.totalItemCount()).toBe(1);
    adapter.dispose?.();
    expect(direct.freed).toBe(true);
  });
});
