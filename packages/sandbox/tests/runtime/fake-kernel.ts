import { secondsToFlicks } from "@muejam/sdk";
import type { IKernelSlice, KernelSliceFactory } from "../../src/runtime/kernel-slice";

export interface FakeKernelState {
  readonly rev: number;
  readonly hash: string;
  readonly durationFlicks: number;
  readonly trackCount: number;
  readonly totalItemCount: number;
}

export interface FakeKernelDisposeTracker {
  disposedCount: number;
}

export function makeKernelState(overrides: Partial<FakeKernelState> = {}): FakeKernelState {
  return {
    rev: 3,
    hash: "c".repeat(64),
    durationFlicks: secondsToFlicks(10),
    trackCount: 2,
    totalItemCount: 1,
    ...overrides,
  };
}

function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

export function encodeFakeSnapshot(state: FakeKernelState): Uint8Array {
  return encodeJson(state);
}

export function encodeFakeWal(
  current: FakeKernelState,
  next: FakeKernelState,
  overrides: { readonly baseRev?: number; readonly baseHash?: string } = {},
): Uint8Array {
  return encodeJson({
    baseRev: overrides.baseRev ?? current.rev,
    baseHash: overrides.baseHash ?? current.hash,
    next,
  });
}

export class FakeKernelSlice implements IKernelSlice {
  state: FakeKernelState;
  disposed = false;
  private readonly tracker?: FakeKernelDisposeTracker;

  constructor(state: FakeKernelState, tracker?: FakeKernelDisposeTracker) {
    this.state = { ...state };
    this.tracker = tracker;
  }

  forkSlice(): IKernelSlice {
    this.assertActive();
    return new FakeKernelSlice(this.state, this.tracker);
  }

  replayWalEnvelopeCbor(bytes: Uint8Array): string {
    this.assertActive();
    let parsed: { baseRev?: number; baseHash?: string; next?: FakeKernelState };
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes)) as typeof parsed;
    } catch {
      throw new Error("invalid WAL CBOR");
    }
    if (
      parsed.baseRev !== this.state.rev ||
      parsed.baseHash !== this.state.hash ||
      parsed.next === undefined
    ) {
      throw new Error("WAL base mismatch");
    }
    this.state = { ...parsed.next };
    return this.state.hash;
  }

  snapshotRev(): number {
    this.assertActive();
    return this.state.rev;
  }

  docHashHex(): string {
    this.assertActive();
    return this.state.hash;
  }

  durationFlicks(): number {
    this.assertActive();
    return this.state.durationFlicks;
  }

  trackCount(): number {
    this.assertActive();
    return this.state.trackCount;
  }

  totalItemCount(): number {
    this.assertActive();
    return this.state.totalItemCount;
  }

  dispose(): void {
    if (!this.disposed) {
      this.disposed = true;
      if (this.tracker !== undefined) {
        this.tracker.disposedCount += 1;
      }
    }
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new Error("kernel slice disposed");
    }
  }
}

export class FakeKernelSliceFactory implements KernelSliceFactory {
  constructor(private readonly tracker?: FakeKernelDisposeTracker) {}

  fromSnapshotCbor(bytes: Uint8Array): IKernelSlice {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<FakeKernelState>;
    if (typeof parsed.rev !== "number" || typeof parsed.hash !== "string") {
      throw new Error("invalid snapshot CBOR");
    }
    return new FakeKernelSlice(makeKernelState(parsed), this.tracker);
  }
}
