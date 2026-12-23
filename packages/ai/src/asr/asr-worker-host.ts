import {
  type NonNegativeFlicks,
  nonNegativeFlicks,
  secondsToFlicks,
  type TranscriptWord,
} from "@muejam/sdk";
import { buildTranscriptDocument } from "./asr-document";
import { settleAllWithin, settleWithin } from "./async-timeout";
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
  ASR_TEARDOWN_STEP_TIMEOUT_MS,
  AsrError,
  type AsrModelManifest,
  type AsrTeardownMetrics,
  type AsrTranscriptDocument,
  type IAsrAudioChunkProvider,
  type IParakeetBackend,
  MAX_ASR_WINDOWS,
  MAX_ASR_WORDS,
} from "./types";
import { computeWindowBounds, sliceCore16kHz, type WindowBounds } from "./window-slicing";
import { assertNotAborted, toAsrErrorPayload } from "./worker-errors";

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

/**
 * Isolated Worker 7 command host.
 * Dispatches `cancel` and `teardown` out-of-band so active transcription jobs abort immediately.
 * Serializes model loads against jobs, aborts both on teardown, and bounds every teardown wait.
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
  private activeLoadAbort: AbortController | null = null;
  private activeLoadPromise: Promise<void> | null = null;
  private activeTeardowns = 0;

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
    this.activeTeardowns += 1;
    try {
      this.activeJobAbort?.abort(new AsrError("ASR_ABORTED", "Job aborted for GPU teardown."));
      this.activeLoadAbort?.abort(
        new AsrError("ASR_ABORTED", "Model load aborted for GPU teardown."),
      );
      await this.settleActiveOperations();
      const metrics: AsrTeardownMetrics = await this.gpuLifecycle.teardown(() =>
        this.backend.dispose(),
      );
      this.loadedManifest = null;
      this.emitOk(requestId, { kind: "teardown", metrics });
    } catch (err) {
      this.emitError(requestId, err);
    } finally {
      this.activeTeardowns -= 1;
    }
  }

  private async settleActiveOperations(): Promise<void> {
    const pending: Promise<unknown>[] = [];
    if (this.activeJobPromise !== null) {
      pending.push(this.activeJobPromise);
    }
    if (this.activeLoadPromise !== null) {
      pending.push(this.activeLoadPromise);
    }
    await settleAllWithin(pending, ASR_TEARDOWN_STEP_TIMEOUT_MS);
  }

  private async handleStatus(requestId: string): Promise<void> {
    try {
      const cachedBytes = await this.cacheManager.getCachedBytes();
      this.emitOk(requestId, {
        kind: "status",
        status: {
          modelLoaded: this.loadedManifest !== null,
          modelId: this.loadedManifest?.modelId ?? null,
          modelVersion: this.loadedManifest?.version ?? null,
          busy:
            this.activeJobId !== null ||
            this.activeLoadPromise !== null ||
            this.activeTeardowns > 0,
          cachedBytes,
          gpuDeviceActive: this.gpuLifecycle.isDeviceActive,
          retainedBufferCount: this.gpuLifecycle.retainedBufferCount,
        },
      });
    } catch (err) {
      this.emitError(requestId, err);
    }
  }

  private async handleLoadModel(requestId: string, manifest: AsrModelManifest): Promise<void> {
    try {
      this.assertEnabled();
      if (this.activeTeardowns > 0) {
        throw new AsrError("ASR_BUSY", "Cannot load model while Worker 7 is tearing down.");
      }
      if (this.activeJobId !== null) {
        throw new AsrError("ASR_BUSY", "Cannot load model while a transcription job is active.");
      }
      if (this.activeLoadPromise !== null) {
        throw new AsrError("ASR_BUSY", "Cannot load model while another model load is active.");
      }
      const abort = new AbortController();
      this.activeLoadAbort = abort;
      const run = this.executeLoadModel(requestId, manifest, abort.signal)
        .catch((err) => {
          this.emitError(requestId, err);
        })
        .finally(() => {
          if (this.activeLoadAbort === abort) {
            this.activeLoadAbort = null;
            this.activeLoadPromise = null;
          }
        });
      this.activeLoadPromise = run;
      await run;
    } catch (err) {
      this.emitError(requestId, err);
    }
  }

  private async executeLoadModel(
    requestId: string,
    manifest: AsrModelManifest,
    signal: AbortSignal,
  ): Promise<void> {
    const cached = await this.cacheManager.ensureModel(manifest, signal);
    assertNotAborted(signal, "Model load aborted.");
    const device = await this.gpuLifecycle.acquireDevice();
    assertNotAborted(signal, "Model load aborted.");
    if (this.loadedManifest !== null) {
      const disposed = await settleWithin(
        Promise.resolve().then(() => this.backend.dispose()),
        ASR_TEARDOWN_STEP_TIMEOUT_MS,
      );
      this.loadedManifest = null;
      assertNotAborted(signal, "Model load aborted.");
      if (!disposed) {
        throw new AsrError(
          "ASR_BUSY",
          "Previous ASR backend did not dispose in time; teardown Worker 7 before reloading.",
        );
      }
    }
    await this.backend.load({
      manifest: cached.manifest,
      device,
      trackBuffer: this.gpuLifecycle.bufferTrackerFor(device),
      signal,
    });
    assertNotAborted(signal, "Model load aborted.");
    this.loadedManifest = cached.manifest;
    this.emitOk(requestId, {
      kind: "load_model",
      modelId: cached.manifest.modelId,
      modelVersion: cached.manifest.version,
      cachedBytes: cached.cachedBytes,
    });
  }

  private async handleTranscribe(req: TranscribeRequest): Promise<void> {
    try {
      this.assertEnabled();
      if (this.activeTeardowns > 0) {
        throw new AsrError("ASR_BUSY", "Cannot transcribe while Worker 7 is tearing down.");
      }
      if (this.activeLoadPromise !== null) {
        throw new AsrError("ASR_BUSY", "Cannot transcribe while a model load is active.");
      }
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
    const stride = windowSamples - overlapSamples;
    if (Math.ceil(req.totalSamples / stride) > MAX_ASR_WINDOWS) {
      throw new AsrError("LIMIT_EXCEEDED", `ASR job exceeds ${MAX_ASR_WINDOWS} windows.`);
    }
    let totalDurationFlicks: NonNegativeFlicks;
    try {
      totalDurationFlicks = nonNegativeFlicks(
        Math.max(0, Number(secondsToFlicks(req.totalSamples / req.sourceRateHz))),
      );
    } catch (err) {
      throw new AsrError("LIMIT_EXCEEDED", "ASR job duration exceeds int53 Flicks bounds.", {
        cause: err,
      });
    }
    if (req.totalSamples === 0) {
      return buildTranscriptDocument(req, manifest, totalDurationFlicks, [], []);
    }
    const silenceDetector = new StreamingSilenceDetector({
      thresholdDb: req.silenceThresholdDb,
      minDurationMs: req.silenceMinDurationMs,
    });
    const words: TranscriptWord[] = [];
    let windowStart = 0;
    while (windowStart < req.totalSamples) {
      if (signal.aborted) {
        throw new AsrError("ASR_ABORTED", `Job ${req.jobId} aborted.`);
      }
      const bounds: WindowBounds = computeWindowBounds(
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
    return buildTranscriptDocument(req, manifest, totalDurationFlicks, words, silences);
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
    assertNotAborted(signal, `Job ${req.jobId} aborted.`);
    const pcm16kHz = resampleTo16kHzMono(rawPcm, req.sourceRateHz);
    silenceDetector.feedCoreSlice(sliceCore16kHz(pcm16kHz, bounds, req.sourceRateHz));
    const windowStartSec = bounds.windowStartSample / req.sourceRateHz;
    const result = await this.backend.transcribeWindow({
      pcm16kHz,
      windowStartSec,
      ...(req.language !== undefined ? { language: req.language } : {}),
      signal,
    });
    assertNotAborted(signal, `Job ${req.jobId} aborted.`);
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
}
