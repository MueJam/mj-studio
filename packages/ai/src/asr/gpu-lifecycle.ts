import {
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

/**
 * Owns Worker 7's isolated `GPUDevice` and tracked buffers.
 * Suppresses expected `device.lost` `{ reason: "destroyed" }` events during intentional teardown
 * and guarantees `backend.dispose()` runs before buffer destruction and `device.destroy()`.
 */
export class AsrGpuLifecycle {
  private readonly adapter: IAsrGpuAdapterPort;
  private readonly onDeviceLost?: (info: IAsrGpuDeviceLostInfo) => void;
  private readonly nowMs: () => number;
  private readonly trackedBuffers = new Set<IAsrGpuBufferPort>();
  private device: IAsrGpuDevicePort | null = null;
  private tearingDown = false;
  private activeTeardown: Promise<AsrTeardownMetrics> | null = null;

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

  /** Acquire a fresh isolated `GPUDevice` for Worker 7 (never shared with Media Worker). */
  public async acquireDevice(): Promise<IAsrGpuDevicePort> {
    if (this.device !== null && !this.tearingDown) {
      return this.device;
    }
    if (this.activeTeardown !== null) {
      await this.activeTeardown;
    }
    let acquired: IAsrGpuDevicePort;
    try {
      acquired = await this.adapter.requestDevice();
    } catch (err) {
      throw new AsrError("GPU_UNAVAILABLE", "Failed to acquire WebGPU device for ASR worker.", {
        cause: err,
      });
    }
    this.device = acquired;
    this.tearingDown = false;
    this.watchDeviceLost(acquired);
    return acquired;
  }

  /** Register a GPU buffer so teardown deterministically destroys and releases it. */
  public trackBuffer = <T extends IAsrGpuBufferPort>(buffer: T): T => {
    this.trackedBuffers.add(buffer);
    return buffer;
  };

  /**
   * Idempotently tear down backend resources, all tracked buffers, and `device.destroy()`.
   * Always runs `disposeBackend()` first inside `try/catch` so cleanup never hits a destroyed
   * device and a throwing backend never leaks GPU buffers or the device.
   */
  public teardown(disposeBackend?: () => void | Promise<void>): Promise<AsrTeardownMetrics> {
    if (this.activeTeardown !== null) {
      return this.activeTeardown;
    }
    const run = this.executeTeardown(disposeBackend);
    this.activeTeardown = run;
    void run.finally(() => {
      this.activeTeardown = null;
    });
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
    if (device === null && this.trackedBuffers.size === 0) {
      return {
        destroyed: false,
        destroyedBufferCount: 0,
        retainedBufferCount: 0,
        elapsedMs: Math.max(0, this.nowMs() - startMs),
      };
    }
    this.tearingDown = true;
    let destroyedBufferCount = 0;
    try {
      await this.safeDisposeBackend(disposeBackend);
      destroyedBufferCount = this.destroyAllBuffers();
      if (device !== null) {
        this.device = null;
        device.destroy();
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
    try {
      await disposeBackend();
    } catch {
      // Backend disposal failure must never skip buffer/device destruction.
    }
  }

  private destroyAllBuffers(): number {
    let count = 0;
    for (const buffer of this.trackedBuffers) {
      try {
        buffer.destroy();
      } catch {
        // Continue releasing remaining buffers.
      }
      count += 1;
    }
    this.trackedBuffers.clear();
    return count;
  }
}
