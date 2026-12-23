import {
  type NonNegativeFlicks,
  nonNegativeFlicks,
  secondsToFlicks,
  type TranscriptWord,
} from "@muejam/sdk";
import type { AsrGpuLifecycle } from "./gpu-lifecycle";
import type { AsrModelCacheManager } from "./model-cache";
import {
  type AsrOkPayload,
  type AsrWorkerRequest,
  AsrWorkerRequestSchema,
  type AsrWorkerResponse,
} from "./protocol";
import { StreamingSilenceDetector } from "./silence-detector";
import { alignRawWordsToFlicks, resampleTo16kHzMono } from "./timestamp-align";
import {
  ASR_SAMPLE_RATE_HZ,
  AsrError,
  type AsrModelManifest,
  type AsrTeardownMetrics,
  type AsrTranscriptDocument,
  type IAsrAudioChunkProvider,
  type IParakeetBackend,
  MAX_ASR_WINDOWS,
  MAX_ASR_WORDS,
} from "./types";

/** Options configuring `AsrWorkerHost` inside dedicated Worker 7. */
export interface AsrWorkerHostOptions {
  readonly enableLocalAsr: boolean;
  readonly cacheManager: AsrModelCacheManager;
  readonly gpuLifecycle: AsrGpuLifecycle;
  readonly backend: IParakeetBackend;
  readonly audioProvider: IAsrAudioChunkProvider;
  readonly postResponse: (response: AsrWorkerResponse) => void;
}

type TranscribeRequest = Extract<AsrWorkerRequest, { type: "transcribe" }>;

interface WindowBounds {
  readonly windowStartSample: number;
  readonly windowEndSample: number;
  readonly coreStartSample: number;
  readonly coreEndSample: number;
  readonly isLast: boolean;
}

function computeWindowBounds(
  windowStartSample: number,
  windowSamples: number,
  overlapSamples: number,
  totalSamples: number,
): WindowBounds {
  const windowEndSample = Math.min(totalSamples, windowStartSample + windowSamples);
  const isFirst = windowStartSample === 0;
  const isLast = windowEndSample >= totalSamples;
  const halfOverlap = Math.floor(overlapSamples / 2);
  const coreStartSample = isFirst ? 0 : windowStartSample + halfOverlap;
  const coreEndSample = isLast ? totalSamples : windowEndSample - (overlapSamples - halfOverlap);
  return { windowStartSample, windowEndSample, coreStartSample, coreEndSample, isLast };
}

function sliceCore16kHz(
  pcm16kHz: Float32Array,
  bounds: WindowBounds,
  sourceRateHz: number,
): Float32Array {
  const relStart = bounds.coreStartSample - bounds.windowStartSample;
  const relEnd = bounds.coreEndSample - bounds.windowStartSample;
  const startIdx = Math.max(0, Math.round((relStart * ASR_SAMPLE_RATE_HZ) / sourceRateHz));
  const endIdx = Math.min(
    pcm16kHz.length,
    Math.round((relEnd * ASR_SAMPLE_RATE_HZ) / sourceRateHz),
  );
  return endIdx > startIdx ? pcm16kHz.subarray(startIdx, endIdx) : new Float32Array(0);
}

function toAsrErrorPayload(err: unknown): {
  readonly code: AsrError["code"];
  readonly message: string;
} {
  if (err instanceof AsrError) {
    return { code: err.code, message: err.message.slice(0, 1024) || err.code };
  }
  const msg = err instanceof Error ? err.message : String(err);
  return { code: "WORKER_CRASHED", message: msg.length > 0 ? msg.slice(0, 1024) : "Unknown error" };
}

/**
 * Isolated Worker 7 command host.
 * Dispatches `cancel` and `teardown` out-of-band so active transcription jobs abort immediately.
 * Never opens or shares project OPFS `SyncAccessHandle` locks with Worker 6.
 */
export class AsrWorkerHost {
  private readonly enableLocalAsr: boolean;
  private readonly cacheManager: AsrModelCacheManager;
  private readonly gpuLifecycle: AsrGpuLifecycle;
  private readonly backend: IParakeetBackend;
  private readonly audioProvider: IAsrAudioChunkProvider;
  private readonly postResponse: (response: AsrWorkerResponse) => void;

  private loadedManifest: AsrModelManifest | null = null;
  private activeJobId: string | null = null;
  private activeJobAbort: AbortController | null = null;
  private activeJobPromise: Promise<void> | null = null;

  public constructor(options: AsrWorkerHostOptions) {
    this.enableLocalAsr = options.enableLocalAsr;
    this.cacheManager = options.cacheManager;
    this.gpuLifecycle = options.gpuLifecycle;
    this.backend = options.backend;
    this.audioProvider = options.audioProvider;
    this.postResponse = options.postResponse;
  }

  /** Validate and handle an incoming Worker 7 RPC message. */
  public async handleMessage(rawMessage: unknown): Promise<void> {
    const parsed = AsrWorkerRequestSchema.safeParse(rawMessage);
    if (!parsed.success) {
      const reqId =
        typeof rawMessage === "object" &&
        rawMessage !== null &&
        "requestId" in rawMessage &&
        typeof rawMessage.requestId === "string" &&
        rawMessage.requestId.length > 0 &&
        rawMessage.requestId.length <= 128
          ? rawMessage.requestId
          : "unknown";
      this.emitError(reqId, new AsrError("WORKER_PROTOCOL_ERROR", parsed.error.message));
      return;
    }
    const req = parsed.data;
    if (req.type === "cancel") {
      this.handleCancel(req.requestId, req.jobId);
      return;
    }
    if (req.type === "teardown") {
      await this.handleTeardown(req.requestId);
      return;
    }
    if (req.type === "status") {
      await this.handleStatus(req.requestId);
      return;
    }
    if (req.type === "load_model") {
      await this.handleLoadModel(req.requestId, req.manifest);
      return;
    }
    await this.handleTranscribe(req);
  }

  private emitOk(requestId: string, payload: AsrOkPayload): void {
    this.postResponse({ type: "ok", requestId, payload });
  }

  private emitError(requestId: string, err: unknown): void {
    this.postResponse({ type: "error", requestId, error: toAsrErrorPayload(err) });
  }

  private assertEnabled(): void {
    if (!this.enableLocalAsr) {
      throw new AsrError("ASR_DISABLED", "Local WebGPU ASR is disabled by feature flag.");
    }
  }

  private handleCancel(requestId: string, jobId: string): void {
    if (this.activeJobId === jobId && this.activeJobAbort !== null) {
      this.activeJobAbort.abort(new AsrError("ASR_ABORTED", `Job ${jobId} cancelled.`));
      this.emitOk(requestId, { kind: "cancel", cancelled: true });
      return;
    }
    this.emitOk(requestId, { kind: "cancel", cancelled: false });
  }

  private async handleTeardown(requestId: string): Promise<void> {
    if (this.activeJobAbort !== null) {
      this.activeJobAbort.abort(new AsrError("ASR_ABORTED", "Job aborted for GPU teardown."));
    }
    if (this.activeJobPromise !== null) {
      try {
        await this.activeJobPromise;
      } catch {
        // Active job error is already emitted on its own requestId.
      }
    }
    const metrics: AsrTeardownMetrics = await this.gpuLifecycle.teardown(() =>
      this.backend.dispose(),
    );
    this.loadedManifest = null;
    this.emitOk(requestId, { kind: "teardown", metrics });
  }

  private async handleStatus(requestId: string): Promise<void> {
    const cachedBytes = await this.cacheManager.getCachedBytes();
    this.emitOk(requestId, {
      kind: "status",
      status: {
        modelLoaded: this.loadedManifest !== null,
        modelId: this.loadedManifest?.modelId ?? null,
        modelVersion: this.loadedManifest?.version ?? null,
        busy: this.activeJobId !== null,
        cachedBytes,
        gpuDeviceActive: this.gpuLifecycle.isDeviceActive,
        retainedBufferCount: this.gpuLifecycle.retainedBufferCount,
      },
    });
  }

  private async handleLoadModel(requestId: string, manifest: AsrModelManifest): Promise<void> {
    try {
      this.assertEnabled();
      if (this.activeJobId !== null) {
        throw new AsrError("ASR_BUSY", "Cannot load model while a transcription job is active.");
      }
      const abort = new AbortController();
      const cached = await this.cacheManager.ensureModel(manifest, abort.signal);
      const device = await this.gpuLifecycle.acquireDevice();
      await this.backend.load({
        manifest: cached.manifest,
        device,
        trackBuffer: this.gpuLifecycle.trackBuffer,
        signal: abort.signal,
      });
      this.loadedManifest = cached.manifest;
      this.emitOk(requestId, {
        kind: "load_model",
        modelId: cached.manifest.modelId,
        modelVersion: cached.manifest.version,
        cachedBytes: cached.cachedBytes,
      });
    } catch (err) {
      this.emitError(requestId, err);
    }
  }

  private async handleTranscribe(req: TranscribeRequest): Promise<void> {
    try {
      this.assertEnabled();
      if (this.loadedManifest === null) {
        throw new AsrError("MODEL_NOT_LOADED", "No ASR model loaded in Worker 7.");
      }
      if (this.activeJobId !== null) {
        throw new AsrError("ASR_BUSY", `Worker 7 is busy running job '${this.activeJobId}'.`);
      }
      const abort = new AbortController();
      this.activeJobId = req.jobId;
      this.activeJobAbort = abort;
      const run = this.executeTranscribe(req, this.loadedManifest, abort.signal)
        .then((document) => {
          this.emitOk(req.requestId, { kind: "transcribe", document });
        })
        .catch((err) => {
          this.emitError(req.requestId, err);
        })
        .finally(() => {
          if (this.activeJobId === req.jobId) {
            this.activeJobId = null;
            this.activeJobAbort = null;
            this.activeJobPromise = null;
          }
        });
      this.activeJobPromise = run;
      await run;
    } catch (err) {
      this.emitError(req.requestId, err);
    }
  }

  private async executeTranscribe(
    req: TranscribeRequest,
    manifest: AsrModelManifest,
    signal: AbortSignal,
  ): Promise<AsrTranscriptDocument> {
    const windowSamples = Math.max(1, Math.round(req.windowSec * req.sourceRateHz));
    const overlapSamples = Math.round(req.overlapSec * req.sourceRateHz);
    if (overlapSamples >= windowSamples) {
      throw new AsrError("INVALID_AUDIO_INPUT", "overlapSec must be strictly less than windowSec.");
    }
    const totalDurationFlicks: NonNegativeFlicks = nonNegativeFlicks(
      Math.max(0, Number(secondsToFlicks(req.totalSamples / req.sourceRateHz))),
    );
    if (req.totalSamples === 0) {
      return this.buildDocument(req, manifest, totalDurationFlicks, [], []);
    }
    const silenceDetector = new StreamingSilenceDetector({
      thresholdDb: req.silenceThresholdDb,
      minDurationMs: req.silenceMinDurationMs,
    });
    const words: TranscriptWord[] = [];
    const stride = windowSamples - overlapSamples;
    if (Math.ceil(req.totalSamples / stride) > MAX_ASR_WINDOWS) {
      throw new AsrError("LIMIT_EXCEEDED", `ASR job exceeds ${MAX_ASR_WINDOWS} windows.`);
    }
    let windowStart = 0;
    while (windowStart < req.totalSamples) {
      if (signal.aborted) {
        throw new AsrError("ASR_ABORTED", `Job ${req.jobId} aborted.`);
      }
      const bounds = computeWindowBounds(
        windowStart,
        windowSamples,
        overlapSamples,
        req.totalSamples,
      );
      await this.processWindow(req, bounds, totalDurationFlicks, silenceDetector, words, signal);
      this.postResponse({
        type: "progress",
        requestId: req.requestId,
        jobId: req.jobId,
        completedSamples: bounds.coreEndSample,
        totalSamples: req.totalSamples,
      });
      if (bounds.isLast) {
        break;
      }
      windowStart += stride;
    }
    const silences = silenceDetector.finalize(totalDurationFlicks);
    return this.buildDocument(req, manifest, totalDurationFlicks, words, silences);
  }

  private async processWindow(
    req: TranscribeRequest,
    bounds: WindowBounds,
    totalDurationFlicks: NonNegativeFlicks,
    silenceDetector: StreamingSilenceDetector,
    words: TranscriptWord[],
    signal: AbortSignal,
  ): Promise<void> {
    const frameCount = bounds.windowEndSample - bounds.windowStartSample;
    const rawPcm = await this.audioProvider.readSamples({
      assetSha256: req.assetSha256,
      startSample: bounds.windowStartSample,
      frameCount,
      signal,
    });
    if (signal.aborted) {
      throw new AsrError("ASR_ABORTED", `Job ${req.jobId} aborted.`);
    }
    const pcm16kHz = resampleTo16kHzMono(rawPcm, req.sourceRateHz);
    silenceDetector.feedCoreSlice(sliceCore16kHz(pcm16kHz, bounds, req.sourceRateHz));
    const windowStartSec = bounds.windowStartSample / req.sourceRateHz;
    const result = await this.backend.transcribeWindow({
      pcm16kHz,
      windowStartSec,
      ...(req.language !== undefined ? { language: req.language } : {}),
      signal,
    });
    if (signal.aborted) {
      throw new AsrError("ASR_ABORTED", `Job ${req.jobId} aborted.`);
    }
    const aligned = alignRawWordsToFlicks({
      rawWords: result.words,
      windowStartSec,
      coreStartSec: bounds.coreStartSample / req.sourceRateHz,
      coreEndSec: bounds.coreEndSample / req.sourceRateHz,
      isLastWindow: bounds.isLast,
      totalDurationFlicks,
      prevEndFlicks: words.at(-1)?.endFlicks ?? 0,
      nextWordIndex: words.length,
      remainingBudget: MAX_ASR_WORDS - words.length,
    });
    for (const word of aligned) {
      words.push(word);
    }
  }

  private buildDocument(
    req: TranscribeRequest,
    manifest: AsrModelManifest,
    durationFlicks: NonNegativeFlicks,
    words: readonly TranscriptWord[],
    silences: AsrTranscriptDocument["silences"],
  ): AsrTranscriptDocument {
    return {
      schemaVersion: 1,
      assetSha256: req.assetSha256,
      modelId: manifest.modelId,
      modelVersion: manifest.version,
      sampleRateHz: ASR_SAMPLE_RATE_HZ,
      durationFlicks,
      words,
      silences,
    };
  }
}
