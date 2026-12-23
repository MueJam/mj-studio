import { SandboxError } from "./errors";
import { MAX_SNAPSHOT_CBOR_BYTES, MAX_WAL_BYTES } from "./limits";

export interface KernelSliceMetadata {
  readonly snapshotRev: number;
  readonly docHashHex: string;
  readonly durationFlicks: number;
  readonly trackCount: number;
  readonly totalItemCount: number;
}

export interface IKernelSlice {
  forkSlice(): IKernelSlice;
  replayWalEnvelopeCbor(bytes: Uint8Array): string;
  snapshotRev(): number;
  docHashHex(): string;
  durationFlicks(): number;
  trackCount(): number;
  totalItemCount(): number;
  dispose?(): void;
}

export interface KernelSliceFactory {
  fromSnapshotCbor(bytes: Uint8Array): IKernelSlice;
}

/** Structural subset of T-008 `WasmTimelineKernel` (`wasm-bindgen` preserves snake_case names). */
export interface WasmTimelineKernelLike {
  fork_slice(): WasmTimelineKernelLike;
  replay_wal_envelope_cbor(bytes: Uint8Array): string;
  snapshot_rev(): number;
  doc_hash_hex(): string;
  duration_flicks(): number;
  track_count(): number;
  total_item_count(): number;
  free?(): void;
}

export interface WasmTimelineKernelConstructor {
  new (
    widthPx: number,
    heightPx: number,
    fpsNum: number,
    fpsDen: number,
    colorSpaceCode: number,
    audioSampleRateHz: number,
  ): WasmTimelineKernelLike;
  from_snapshot_cbor(bytes: Uint8Array): WasmTimelineKernelLike;
}

function disposeQuietly(slice: IKernelSlice | undefined | null): void {
  if (slice === undefined || slice === null) {
    return;
  }
  try {
    slice.dispose?.();
  } catch {
    // Best-effort cleanup on an untrusted/invalid slice handle.
  }
}

function mapKernelError(error: unknown, fallbackMessage: string): SandboxError {
  if (error instanceof SandboxError) {
    return error;
  }
  return new SandboxError("invalid_state", fallbackMessage, { cause: error });
}

function requireFiniteInt(value: number, label: string, min = 0): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < min) {
    throw new SandboxError("invalid_state", `Kernel slice returned an invalid ${label}.`);
  }
  return value;
}

function readMetadata(slice: IKernelSlice): KernelSliceMetadata {
  const docHashHex = slice.docHashHex();
  if (typeof docHashHex !== "string" || !/^[0-9a-f]{64}$/.test(docHashHex)) {
    throw new SandboxError("invalid_state", "Kernel slice returned an invalid doc hash.");
  }
  return {
    snapshotRev: requireFiniteInt(slice.snapshotRev(), "snapshot revision"),
    docHashHex,
    durationFlicks: requireFiniteInt(slice.durationFlicks(), "duration"),
    trackCount: requireFiniteInt(slice.trackCount(), "track count"),
    totalItemCount: requireFiniteInt(slice.totalItemCount(), "item count"),
  };
}

function assertCborBytes(bytes: unknown, maxBytes: number, label: string): Uint8Array {
  if (!(bytes instanceof Uint8Array)) {
    throw new SandboxError("invalid_request", `${label} must be a Uint8Array.`);
  }
  if (bytes.byteLength > maxBytes) {
    throw new SandboxError("limit_exceeded", `${label} exceeds the ${maxBytes} byte limit.`);
  }
  return bytes;
}

/** Adapts a T-008 `WasmTimelineKernel` instance to the sandbox slice port. */
export function createWasmKernelSliceAdapter(kernel: WasmTimelineKernelLike): IKernelSlice {
  return {
    forkSlice: () => createWasmKernelSliceAdapter(kernel.fork_slice()),
    replayWalEnvelopeCbor: (bytes) => kernel.replay_wal_envelope_cbor(bytes),
    snapshotRev: () => kernel.snapshot_rev(),
    docHashHex: () => kernel.doc_hash_hex(),
    durationFlicks: () => kernel.duration_flicks(),
    trackCount: () => kernel.track_count(),
    totalItemCount: () => kernel.total_item_count(),
    dispose: () => kernel.free?.(),
  };
}

/** Builds a slice factory over the T-008 `WasmTimelineKernel.from_snapshot_cbor` static method. */
export function createWasmKernelSliceFactory(
  kernelConstructor: WasmTimelineKernelConstructor,
): KernelSliceFactory {
  return {
    fromSnapshotCbor(bytes: Uint8Array): IKernelSlice {
      return createWasmKernelSliceAdapter(kernelConstructor.from_snapshot_cbor(bytes));
    },
  };
}

/**
 * Owns the canonical local kernel slice and synchronizes snapshots/WAL envelopes atomically.
 * Every sandbox execution receives a disposable fork so untrusted code never sees or mutates
 * the canonical slice.
 */
export class KernelSliceSync {
  private current: IKernelSlice | null;
  private readonly factory: KernelSliceFactory | undefined;
  private disposed = false;

  constructor(options: { readonly initial?: IKernelSlice; readonly factory?: KernelSliceFactory }) {
    if (options.initial === undefined && options.factory === undefined) {
      throw new SandboxError(
        "invalid_request",
        "Kernel slice sync requires an initial slice or snapshot factory.",
      );
    }
    this.current = options.initial ?? null;
    this.factory = options.factory;
  }

  get metadata(): KernelSliceMetadata {
    this.assertActive();
    return readMetadata(this.requireCurrent());
  }

  fork(): { readonly slice: IKernelSlice; readonly metadata: KernelSliceMetadata } {
    this.assertActive();
    const current = this.requireCurrent();
    let fork: IKernelSlice;
    try {
      fork = current.forkSlice();
    } catch (error) {
      throw mapKernelError(error, "Kernel slice fork failed.");
    }
    try {
      const metadata = readMetadata(fork);
      return { slice: fork, metadata };
    } catch (error) {
      disposeQuietly(fork);
      throw mapKernelError(error, "Kernel slice fork failed.");
    }
  }

  syncSnapshotCbor(bytes: Uint8Array): KernelSliceMetadata {
    this.assertActive();
    const snapshotBytes = assertCborBytes(bytes, MAX_SNAPSHOT_CBOR_BYTES, "Kernel snapshot");
    if (this.factory === undefined) {
      throw new SandboxError("invalid_state", "Kernel slice snapshot factory is not configured.");
    }
    let next: IKernelSlice | undefined;
    try {
      next = this.factory.fromSnapshotCbor(snapshotBytes);
      const metadata = readMetadata(next);
      this.replaceCurrent(next);
      next = undefined;
      return metadata;
    } catch (error) {
      disposeQuietly(next);
      throw mapKernelError(error, "Kernel slice snapshot sync failed.");
    }
  }

  syncWalEnvelopeCbor(bytes: Uint8Array): KernelSliceMetadata {
    this.assertActive();
    const walBytes = assertCborBytes(bytes, MAX_WAL_BYTES, "Kernel WAL envelope");
    const current = this.requireCurrent();
    let next: IKernelSlice | undefined;
    try {
      next = current.forkSlice();
      next.replayWalEnvelopeCbor(walBytes);
      const metadata = readMetadata(next);
      this.replaceCurrent(next);
      next = undefined;
      return metadata;
    } catch (error) {
      disposeQuietly(next);
      throw mapKernelError(error, "Kernel slice WAL sync failed.");
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    const current = this.current;
    this.current = null;
    disposeQuietly(current);
  }

  private replaceCurrent(next: IKernelSlice): void {
    const previous = this.current;
    this.current = next;
    disposeQuietly(previous);
  }

  private requireCurrent(): IKernelSlice {
    if (this.current === null) {
      throw new SandboxError("invalid_state", "Kernel slice is not initialized.");
    }
    return this.current;
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new SandboxError("invalid_state", "Kernel slice sync is disposed.");
    }
  }
}
