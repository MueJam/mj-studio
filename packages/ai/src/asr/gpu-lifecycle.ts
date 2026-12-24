import { settleWithin } from "./async-timeout";
import {
  ASR_TEARDOWN_STEP_TIMEOUT_MS,
  AsrError,
  type AsrTeardownMetrics,
  type IAsrGpuAdapterPort,
  type IAsrGpuBufferPort,
  type IAsrGpuDeviceLostInfo,
  type IAsrGpuDevicePort,
} from "./types";

/** Options configuring `AsrGpuLifecycle`. */
export interface AsrGpuLifecycleOptions {
  readonly adapter: IAsrGpuAdapterPort;
  readonly onDeviceLost?: (info: IAsrGpuDeviceLostInfo) => void;
  readonly nowMs?: () => number;
}

function destroyBufferQuietly(buffer: IAsrGpuBufferPort): void {
  try {
    buffer.destroy();
  } catch {
    // Best-effort cleanup; the caller still receives the lifecycle error.
  }
}

function destroyDeviceQuietly(device: IAsrGpuDevicePort): void {
  try {
    device.destroy();
  } catch {
    // A throwing device.destroy() must never block teardown completion.
  }
}

/**
 * Owns Worker 7's isolated `GPUDevice` and tracked buffers.
 * Suppresses expected `device.lost` `{ reason: "destroyed" }` events during intentional teardown
 * and guarantees `backend.dispose()` (bounded) runs before buffer destruction and `device.destroy()`.
 */
export class AsrGpuLifecycle {
  private readonly adapter: IAsrGpuAdapterPort;
  private readonly onDeviceLost?: (info: IAsrGpuDeviceLostInfo) => void;
  private readonly nowMs: () => number;
  private readonly trackedBuffers = new Set<IAsrGpuBufferPort>();
  private device: IAsrGpuDevicePort | null = null;
  private tearingDown = false;
  private activeTeardown: Promise<AsrTeardownMetrics> | null = null;
  private pendingAcquire: Promise<IAsrGpuDevicePort> | null = null;
  private sessionEpoch = 0;

  public constructor(options: AsrGpuLifecycleOptions) {
    this.adapter = options.adapter;
    if (options.onDeviceLost !== undefined) {
      this.onDeviceLost = options.onDeviceLost;
    }
    this.nowMs = options.nowMs ?? (() => performance.now());
  }

  /** Whether Worker 7 currently owns an active `GPUDevice`. */
  public get isDeviceActive(): boolean {
    return this.device !== null && !this.tearingDown;
  }

  /** Number of tracked GPU buffers not yet destroyed. */
  public get retainedBufferCount(): number {
    return this.trackedBuffers.size;
  }

  /**
   * Acquire a fresh isolated `GPUDevice` for Worker 7 (never shared with Media Worker).
   * Single-flight: concurrent callers share one `requestDevice()` and never leak a superseded device.
   */
  public async acquireDevice(): Promise<IAsrGpuDevicePort> {
    if (this.activeTeardown !== null) {
      await this.activeTeardown.catch(() => undefined);
    }
    if (this.device !== null && !this.tearingDown) {
      return this.device;
    }
    if (this.tearingDown) {
      throw new AsrError("ASR_ABORTED", "ASR GPU teardown is in progress.");
    }
    if (this.pendingAcquire === null) {
      const epoch = this.sessionEpoch;
      const pending = this.requestDeviceForEpoch(epoch);
      this.pendingAcquire = pending;
      const clear = (): void => {
        if (this.pendingAcquire === pending) {
          this.pendingAcquire = null;
        }
      };
      void pending.then(clear, clear);
    }
    return this.pendingAcquire;
  }

  private async requestDeviceForEpoch(epoch: number): Promise<IAsrGpuDevicePort> {
    let acquired: IAsrGpuDevicePort;
    try {
      acquired = await this.adapter.requestDevice();
    } catch (err) {
      throw new AsrError("GPU_UNAVAILABLE", "Failed to acquire WebGPU device for ASR worker.", {
        cause: err,
      });
    }
    if (this.tearingDown || this.sessionEpoch !== epoch) {
      destroyDeviceQuietly(acquired);
      throw new AsrError("ASR_ABORTED", "ASR GPU acquisition aborted by teardown.");
    }
    this.device = acquired;
    this.watchDeviceLost(acquired);
    return acquired;
  }

  /** Register a GPU buffer against the live session; rejects and destroys stale registrations. */
  public trackBuffer = <T extends IAsrGpuBufferPort>(buffer: T): T => {
    if (this.tearingDown || this.device === null) {
      destroyBufferQuietly(buffer);
      throw new AsrError("ASR_ABORTED", "Cannot register a GPU buffer without an active session.");
    }
    this.trackedBuffers.add(buffer);
    return buffer;
  };

  /** Bind `trackBuffer` to one specific device session so stale loads can never register late. */
  public bufferTrackerFor(
    device: IAsrGpuDevicePort,
  ): <T extends IAsrGpuBufferPort>(buffer: T) => T {
    return <T extends IAsrGpuBufferPort>(buffer: T): T => {
      if (this.tearingDown || this.device !== device) {
        destroyBufferQuietly(buffer);
        throw new AsrError("ASR_ABORTED", "ASR GPU session ended before buffer registration.");
      }
      this.trackedBuffers.add(buffer);
      return buffer;
    };
  }

  /**
   * Idempotently tear down backend resources, all tracked buffers, and `device.destroy()`.
   * `disposeBackend` runs first with a bounded wait so a hung backend never blocks GPU cleanup.
   */
  public teardown(disposeBackend?: () => void | Promise<void>): Promise<AsrTeardownMetrics> {
    if (this.activeTeardown !== null) {
      return this.activeTeardown;
    }
    this.sessionEpoch += 1;
    this.pendingAcquire = null;
    const run = this.executeTeardown(disposeBackend);
    this.activeTeardown = run;
    const clear = (): void => {
      if (this.activeTeardown === run) {
        this.activeTeardown = null;
      }
    };
    void run.then(clear, clear);
    return run;
  }

  private watchDeviceLost(device: IAsrGpuDevicePort): void {
    void device.lost.then((info) => {
      if (this.device !== device || this.tearingDown || info.reason === "destroyed") {
        return;
      }
      // Never hand out a lost device again; tracked buffers are still released on teardown.
      this.device = null;
      this.onDeviceLost?.(info);
    });
  }

  private async executeTeardown(
    disposeBackend?: () => void | Promise<void>,
  ): Promise<AsrTeardownMetrics> {
    const startMs = this.nowMs();
    const device = this.device;
    this.tearingDown = true;
    let destroyedBufferCount = 0;
    try {
      await this.safeDisposeBackend(disposeBackend);
      destroyedBufferCount = this.destroyAllBuffers();
      if (device !== null) {
        this.device = null;
        destroyDeviceQuietly(device);
      }
    } finally {
      this.tearingDown = false;
    }
    return {
      destroyed: device !== null,
      destroyedBufferCount,
      retainedBufferCount: this.trackedBuffers.size,
      elapsedMs: Math.max(0, this.nowMs() - startMs),
    };
  }

  private async safeDisposeBackend(disposeBackend?: () => void | Promise<void>): Promise<void> {
    if (disposeBackend === undefined) {
      return;
    }
    const disposePromise = Promise.resolve().then(() => disposeBackend());
    await settleWithin(disposePromise, ASR_TEARDOWN_STEP_TIMEOUT_MS);
  }

  private destroyAllBuffers(): number {
    let count = 0;
    for (const buffer of this.trackedBuffers) {
      destroyBufferQuietly(buffer);
      count += 1;
    }
    this.trackedBuffers.clear();
    return count;
  }
}
