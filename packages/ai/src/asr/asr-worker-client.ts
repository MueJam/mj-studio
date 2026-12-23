import { type AsrOkPayload, type AsrWorkerRequest, AsrWorkerResponseSchema } from "./protocol";
import {
  ASR_TEARDOWN_DEADLINE_MS,
  ASR_TEARDOWN_SAFETY_MARGIN_MS,
  AsrError,
  type AsrModelManifest,
  type AsrTeardownMetrics,
  type AsrTranscriptDocument,
  type AsrWorkerStatus,
  brandTranscriptDocument,
  DEFAULT_IDLE_TEARDOWN_MS,
  type IAsrWorkerPort,
  MAX_IDLE_TEARDOWN_MS,
} from "./types";

/** Parameters for `AsrWorkerClient.transcribe`. */
export interface TranscribeJobParams {
  readonly jobId: string;
  readonly assetSha256: string;
  readonly sourceRateHz: number;
  readonly totalSamples: number;
  readonly windowSec?: number;
  readonly overlapSec?: number;
  readonly silenceThresholdDb?: number;
  readonly silenceMinDurationMs?: number;
  readonly language?: string;
  readonly onProgress?: (completedSamples: number, totalSamples: number) => void;
}

/** Options configuring `AsrWorkerClient`. */
export interface AsrWorkerClientOptions {
  readonly enableLocalAsr: boolean;
  readonly createWorker: () => IAsrWorkerPort;
  readonly idleTeardownMs?: number;
}

interface PendingRequest {
  readonly type: AsrWorkerRequest["type"];
  readonly resolve: (payload: AsrOkPayload) => void;
  readonly reject: (err: AsrError) => void;
  readonly onProgress?: (completedSamples: number, totalSamples: number) => void;
}

function validateIdleTeardownMs(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > MAX_IDLE_TEARDOWN_MS) {
    throw new RangeError(
      `idleTeardownMs must be finite and within [0, ${MAX_IDLE_TEARDOWN_MS}], got ${value}.`,
    );
  }
  return value;
}

/**
 * Main-thread coordinator for isolated Worker 7.
 * Enforces `idleTeardownMs + ackTimeoutMs + safety margin <= 2_000 ms`, lazy spawning, crash handling,
 * and unconditional `worker.terminate()` even if Worker 7 hangs.
 */
export class AsrWorkerClient {
  private readonly enableLocalAsr: boolean;
  private readonly createWorker: () => IAsrWorkerPort;
  private readonly idleTeardownMs: number;
  private readonly ackTimeoutMs: number;
  private readonly pending = new Map<string, PendingRequest>();

  private worker: IAsrWorkerPort | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private teardownDeadlineTimer: ReturnType<typeof setTimeout> | null = null;
  private activeTeardown: Promise<AsrTeardownMetrics> | null = null;
  private requestCounter = 0;
  private inFlightOps = 0;
  private operationEpoch = 0;

  public constructor(options: AsrWorkerClientOptions) {
    this.enableLocalAsr = options.enableLocalAsr;
    this.createWorker = options.createWorker;
    this.idleTeardownMs = validateIdleTeardownMs(
      options.idleTeardownMs ?? DEFAULT_IDLE_TEARDOWN_MS,
    );
    this.ackTimeoutMs = Math.max(
      250,
      ASR_TEARDOWN_DEADLINE_MS - this.idleTeardownMs - ASR_TEARDOWN_SAFETY_MARGIN_MS,
    );
  }

  /** Whether a Worker 7 instance is currently alive. */
  public get isWorkerAlive(): boolean {
    return this.worker !== null;
  }

  /** Load and cache a verified Parakeet model manifest inside Worker 7. */
  public async loadModel(manifest: AsrModelManifest): Promise<{
    readonly modelId: string;
    readonly modelVersion: string;
    readonly cachedBytes: number;
  }> {
    this.assertEnabled();
    return this.runTracked(async () => {
      const payload = await this.sendRequest({
        type: "load_model",
        requestId: this.nextRequestId(),
        manifest,
      });
      if (payload.kind !== "load_model") {
        throw new AsrError("WORKER_PROTOCOL_ERROR", `Unexpected payload kind: ${payload.kind}`);
      }
      return {
        modelId: payload.modelId,
        modelVersion: payload.modelVersion,
        cachedBytes: payload.cachedBytes,
      };
    });
  }

  /**
   * Register a GPU-using operation synchronously before any await so an immediately following
   * `teardownNow()` bumps the epoch and cancels it before it can dispatch.
   * Idle teardown is armed only once no load/transcribe remains in flight.
   */
  private runTracked<T>(operation: () => Promise<T>): Promise<T> {
    this.clearIdleTimer();
    this.inFlightOps += 1;
    const epoch = this.operationEpoch;
    const run = async (): Promise<T> => {
      try {
        await this.awaitActiveTeardown();
        if (epoch !== this.operationEpoch) {
          throw new AsrError("ASR_ABORTED", "ASR operation aborted by teardown.");
        }
        return await operation();
      } finally {
        this.inFlightOps -= 1;
        if (this.inFlightOps === 0) {
          this.scheduleIdleTeardown();
        }
      }
    };
    return run();
  }

  /** Run a transcription job on Worker 7 and schedule bounded idle GPU teardown after completion. */
  public async transcribe(params: TranscribeJobParams): Promise<AsrTranscriptDocument> {
    this.assertEnabled();
    const request: AsrWorkerRequest = {
      type: "transcribe",
      requestId: this.nextRequestId(),
      jobId: params.jobId,
      assetSha256: params.assetSha256,
      sourceRateHz: params.sourceRateHz,
      totalSamples: params.totalSamples,
      windowSec: params.windowSec ?? 30,
      overlapSec: params.overlapSec ?? 2,
      silenceThresholdDb: params.silenceThresholdDb ?? -40,
      silenceMinDurationMs: params.silenceMinDurationMs ?? 200,
      ...(params.language !== undefined ? { language: params.language } : {}),
    };
    return this.runTracked(async () => {
      const payload = await this.sendRequest(request, params.onProgress);
      if (payload.kind !== "transcribe") {
        throw new AsrError("WORKER_PROTOCOL_ERROR", `Unexpected payload kind: ${payload.kind}`);
      }
      return brandTranscriptDocument(payload.document);
    });
  }

  /** Cancel an in-flight job out-of-band without waiting for transcription completion. */
  public async cancel(jobId: string): Promise<boolean> {
    if (this.worker === null) {
      return false;
    }
    const payload = await this.sendRequest({
      type: "cancel",
      requestId: this.nextRequestId(),
      jobId,
    });
    return payload.kind === "cancel" ? payload.cancelled : false;
  }

  /** Query live Worker 7 status without spawning a worker if idle. */
  public async getStatus(): Promise<AsrWorkerStatus | null> {
    if (this.worker === null) {
      return null;
    }
    const payload = await this.sendRequest({
      type: "status",
      requestId: this.nextRequestId(),
    });
    return payload.kind === "status" ? payload.status : null;
  }

  /**
   * Immediately request GPU teardown and terminate Worker 7 within `ackTimeoutMs`.
   * Rejects any remaining non-teardown in-flight requests with `AsrError("ASR_ABORTED")`.
   */
  public teardownNow(): Promise<AsrTeardownMetrics> {
    this.clearIdleTimer();
    this.operationEpoch += 1;
    if (this.activeTeardown !== null) {
      return this.activeTeardown;
    }
    if (this.worker === null) {
      return Promise.resolve({
        destroyed: false,
        destroyedBufferCount: 0,
        retainedBufferCount: 0,
        elapsedMs: 0,
      });
    }
    const run = this.executeTeardown().finally(() => {
      this.activeTeardown = null;
    });
    this.activeTeardown = run;
    return run;
  }

  private assertEnabled(): void {
    if (!this.enableLocalAsr) {
      throw new AsrError("ASR_DISABLED", "Local WebGPU ASR is disabled by feature flag.");
    }
  }

  private async awaitActiveTeardown(): Promise<void> {
    if (this.activeTeardown !== null) {
      try {
        await this.activeTeardown;
      } catch {
        // Prior forced teardown still left worker terminated; next job can spawn fresh.
      }
    }
  }

  private ensureWorker(): IAsrWorkerPort {
    if (this.worker !== null) {
      return this.worker;
    }
    const worker = this.createWorker();
    worker.onmessage = (event) => this.handleWorkerMessage(event.data);
    worker.onerror = (event) => {
      const msg = event.message ?? "Worker 7 encountered an unhandled runtime error.";
      this.failAndTerminate(new AsrError("WORKER_CRASHED", msg));
    };
    worker.onmessageerror = () => {
      this.failAndTerminate(
        new AsrError("WORKER_PROTOCOL_ERROR", "Worker 7 message deserialization failed."),
      );
    };
    this.worker = worker;
    return worker;
  }

  private nextRequestId(): string {
    this.requestCounter += 1;
    return `asr_req_${this.requestCounter}`;
  }

  private sendRequest(
    request: AsrWorkerRequest,
    onProgress?: (completedSamples: number, totalSamples: number) => void,
  ): Promise<AsrOkPayload> {
    const worker = this.ensureWorker();
    return new Promise<AsrOkPayload>((resolve, reject) => {
      this.pending.set(request.requestId, {
        type: request.type,
        resolve,
        reject,
        ...(onProgress !== undefined ? { onProgress } : {}),
      });
      worker.postMessage(request);
    });
  }

  private handleWorkerMessage(rawData: unknown): void {
    const parsed = AsrWorkerResponseSchema.safeParse(rawData);
    if (!parsed.success) {
      this.failAndTerminate(new AsrError("WORKER_PROTOCOL_ERROR", parsed.error.message));
      return;
    }
    const response = parsed.data;
    const entry = this.pending.get(response.requestId);
    if (entry === undefined) {
      return;
    }
    if (response.type === "progress") {
      entry.onProgress?.(response.completedSamples, response.totalSamples);
      return;
    }
    this.pending.delete(response.requestId);
    if (response.type === "ok") {
      entry.resolve(response.payload);
      return;
    }
    entry.reject(new AsrError(response.error.code, response.error.message));
  }

  private scheduleIdleTeardown(): void {
    this.clearIdleTimer();
    if (this.worker === null || this.activeTeardown !== null) {
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      void this.teardownNow().catch(() => {
        // Worker is already terminated on idle teardown timeout.
      });
    }, this.idleTeardownMs);
  }

  private async executeTeardown(): Promise<AsrTeardownMetrics> {
    const worker = this.worker;
    if (worker === null) {
      return {
        destroyed: false,
        destroyedBufferCount: 0,
        retainedBufferCount: 0,
        elapsedMs: 0,
      };
    }
    const requestId = this.nextRequestId();
    const teardownPromise = new Promise<AsrOkPayload>((resolve, reject) => {
      this.pending.set(requestId, { type: "teardown", resolve, reject });
      this.teardownDeadlineTimer = setTimeout(() => {
        this.teardownDeadlineTimer = null;
        reject(
          new AsrError(
            "TEARDOWN_TIMEOUT",
            `Worker 7 failed to acknowledge teardown within ${this.ackTimeoutMs} ms.`,
          ),
        );
      }, this.ackTimeoutMs);
      worker.postMessage({ type: "teardown", requestId });
    });
    try {
      const payload = await teardownPromise;
      if (payload.kind !== "teardown") {
        throw new AsrError("WORKER_PROTOCOL_ERROR", `Unexpected teardown reply: ${payload.kind}`);
      }
      return payload.metrics;
    } finally {
      this.clearTeardownTimer();
      this.rejectPendingNonTeardown(
        new AsrError("ASR_ABORTED", "Worker 7 terminated during teardown."),
      );
      this.pending.delete(requestId);
      this.terminateWorker();
    }
  }

  private rejectPendingNonTeardown(err: AsrError): void {
    for (const [id, entry] of this.pending) {
      if (entry.type !== "teardown") {
        this.pending.delete(id);
        entry.reject(err);
      }
    }
  }

  private failAndTerminate(err: AsrError): void {
    this.clearIdleTimer();
    this.clearTeardownTimer();
    const entries = Array.from(this.pending.values());
    this.pending.clear();
    this.terminateWorker();
    for (const entry of entries) {
      entry.reject(err);
    }
  }

  private terminateWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (worker === null) {
      return;
    }
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private clearTeardownTimer(): void {
    if (this.teardownDeadlineTimer !== null) {
      clearTimeout(this.teardownDeadlineTimer);
      this.teardownDeadlineTimer = null;
    }
  }
}
