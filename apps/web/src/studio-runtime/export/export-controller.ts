import type {
  ExportProgress,
  ExportTimelineParams,
  ExportTimelineResult,
} from "@muejam/media-engine";
import {
  buildExportFileName,
  type ExportSettings,
  resolvePipelineModeForContainer,
  validateExportSettings,
} from "./export-presets";

export type ExportControllerPhase =
  | "idle"
  | "preparing"
  | "pass1-loudness"
  | "encoding"
  | "validating"
  | "done"
  | "cancelled"
  | "error";

export interface ExportControllerState {
  readonly phase: ExportControllerPhase;
  readonly progressNorm: number;
  readonly etaSeconds: number | null;
  readonly framesEncoded: number;
  readonly totalFrames: number;
  readonly elapsedMs: number;
  readonly errorMessage: string | null;
  readonly result: ExportTimelineResult | null;
  readonly downloadUrl: string | null;
  readonly fileName: string | null;
}

export interface ExportPipelineModule {
  readonly exportTimeline: (params: ExportTimelineParams) => Promise<ExportTimelineResult>;
}

export interface PreparedExportRuntime {
  readonly params: Omit<
    ExportTimelineParams,
    | "exportId"
    | "exportPipeline"
    | "widthPx"
    | "heightPx"
    | "fps"
    | "durationSec"
    | "videoBitrateBps"
    | "audioBitrateBps"
    | "onProgress"
    | "signal"
  >;
  readonly getDownloadBlob?: () => Promise<Blob | null>;
  readonly cleanup?: () => void;
}

export interface ExportControllerOptions {
  readonly loadPipeline?: () => Promise<ExportPipelineModule>;
  readonly prepareRuntime: (ctx: {
    readonly exportId: string;
    readonly settings: ExportSettings;
    readonly startFlicks: number;
    readonly endFlicks: number;
    readonly durationSec: number;
    readonly signal: AbortSignal;
  }) => Promise<PreparedExportRuntime>;
  readonly onStateChange?: (state: ExportControllerState) => void;
  readonly createObjectUrl?: (blob: Blob) => string;
  readonly revokeObjectUrl?: (url: string) => void;
  readonly nowMs?: () => number;
}

export const INITIAL_EXPORT_STATE: ExportControllerState = {
  phase: "idle",
  progressNorm: 0,
  etaSeconds: null,
  framesEncoded: 0,
  totalFrames: 0,
  elapsedMs: 0,
  errorMessage: null,
  result: null,
  downloadUrl: null,
  fileName: null,
};

async function defaultLoadPipeline(): Promise<ExportPipelineModule> {
  const mod = await import("@muejam/media-engine");
  return { exportTimeline: mod.exportTimeline };
}

function clampProgressNorm(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function mapPipelinePhase(phase: ExportProgress["phase"]): ExportControllerPhase {
  switch (phase) {
    case "audio_pass1":
      return "pass1-loudness";
    case "render_and_encode":
      return "encoding";
    case "finalize":
    case "validate":
      return "validating";
    case "done":
      return "done";
  }
}

export function computeEtaSeconds(progressNorm: number, elapsedMs: number): number | null {
  if (!Number.isFinite(progressNorm) || !Number.isFinite(elapsedMs)) return null;
  if (progressNorm <= 0 || progressNorm >= 1 || elapsedMs <= 0) return null;
  return ((elapsedMs / 1_000) * (1 - progressNorm)) / progressNorm;
}

function isAbortFailure(err: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  if (err instanceof Error && (err.name === "AbortError" || err.message.includes("ABORTED"))) {
    return true;
  }
  const code = (err as { readonly code?: unknown } | null)?.code;
  return code === "EXPORT_ABORTED";
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return "Export failed unexpectedly.";
}

function makeExportId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `exp-${crypto.randomUUID()}`;
  }
  return `exp-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

export class ExportController {
  private readonly loadPipeline: () => Promise<ExportPipelineModule>;
  private readonly prepareRuntime: ExportControllerOptions["prepareRuntime"];
  private readonly onStateChange: ((state: ExportControllerState) => void) | undefined;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly revokeObjectUrl: (url: string) => void;
  private readonly nowMs: () => number;

  private state: ExportControllerState = INITIAL_EXPORT_STATE;
  private activeAbort: AbortController | null = null;
  private activeCleanup: (() => void) | null = null;
  private runSequence = 0;

  public constructor(options: ExportControllerOptions) {
    this.loadPipeline = options.loadPipeline ?? defaultLoadPipeline;
    this.prepareRuntime = options.prepareRuntime;
    this.onStateChange = options.onStateChange;
    this.createObjectUrl = options.createObjectUrl ?? ((blob) => URL.createObjectURL(blob));
    this.revokeObjectUrl = options.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url));
    this.nowMs = options.nowMs ?? (() => performance.now());
  }

  public getState(): ExportControllerState {
    return this.state;
  }

  public isRunning(): boolean {
    return this.activeAbort !== null;
  }

  public cancel(): void {
    const abort = this.activeAbort;
    this.activeAbort = null;
    if (abort !== null && !abort.signal.aborted) {
      abort.abort();
    }
    this.runActiveCleanup();
    if (
      this.state.phase === "preparing" ||
      this.state.phase === "pass1-loudness" ||
      this.state.phase === "encoding" ||
      this.state.phase === "validating"
    ) {
      this.emit({
        ...this.state,
        phase: "cancelled",
        etaSeconds: null,
        errorMessage: null,
      });
    }
  }

  public reset(): void {
    this.cancel();
    this.revokeDownloadUrl();
    this.emit(INITIAL_EXPORT_STATE);
  }

  public dispose(): void {
    this.cancel();
    this.revokeDownloadUrl();
  }

  public async start(input: {
    readonly title: string;
    readonly settings: ExportSettings;
    readonly timelineDurationFlicks: number;
  }): Promise<ExportTimelineResult | null> {
    const validation = validateExportSettings(input.settings, input.timelineDurationFlicks);
    if (!validation.ok) {
      this.revokeDownloadUrl();
      this.emit({
        ...INITIAL_EXPORT_STATE,
        phase: "error",
        errorMessage: validation.error,
      });
      return null;
    }

    this.cancel();
    this.revokeDownloadUrl();
    const seq = ++this.runSequence;
    const abort = new AbortController();
    this.activeAbort = abort;
    const startedMs = this.nowMs();
    const exportId = makeExportId();
    const fileName = buildExportFileName(input.title, input.settings.container);

    this.emit({
      ...INITIAL_EXPORT_STATE,
      phase: "preparing",
      fileName,
    });

    try {
      return await this.executeExportRun({
        seq,
        abort,
        exportId,
        fileName,
        settings: input.settings,
        startFlicks: validation.startFlicks,
        endFlicks: validation.endFlicks,
        durationSec: validation.durationSec,
        startedMs,
      });
    } catch (err) {
      return this.handleStartFailure(err, seq, abort.signal);
    } finally {
      if (this.activeAbort === abort) {
        this.activeAbort = null;
      }
      this.runActiveCleanup();
    }
  }

  private async executeExportRun(ctx: {
    readonly seq: number;
    readonly abort: AbortController;
    readonly exportId: string;
    readonly fileName: string;
    readonly settings: ExportSettings;
    readonly startFlicks: number;
    readonly endFlicks: number;
    readonly durationSec: number;
    readonly startedMs: number;
  }): Promise<ExportTimelineResult | null> {
    const pipeline = await this.loadPipeline();
    if (this.isStaleRun(ctx.seq, ctx.abort.signal)) return null;

    const runtime = await this.prepareRuntime({
      exportId: ctx.exportId,
      settings: ctx.settings,
      startFlicks: ctx.startFlicks,
      endFlicks: ctx.endFlicks,
      durationSec: ctx.durationSec,
      signal: ctx.abort.signal,
    });
    this.registerCleanup(runtime.cleanup);
    if (this.isStaleRun(ctx.seq, ctx.abort.signal)) {
      this.runActiveCleanup();
      return null;
    }

    const result = await pipeline.exportTimeline({
      ...runtime.params,
      exportId: ctx.exportId,
      exportPipeline: resolvePipelineModeForContainer(ctx.settings.container),
      widthPx: ctx.settings.widthPx,
      heightPx: ctx.settings.heightPx,
      fps: ctx.settings.fps,
      durationSec: ctx.durationSec,
      videoBitrateBps: ctx.settings.videoBitrateBps,
      audioBitrateBps: ctx.settings.audioBitrateBps,
      signal: ctx.abort.signal,
      onProgress: (progress) => {
        if (!this.isStaleRun(ctx.seq, ctx.abort.signal)) {
          this.handlePipelineProgress(progress, ctx.startedMs);
        }
      },
    });

    if (this.isStaleRun(ctx.seq, ctx.abort.signal)) return null;
    const downloadUrl = await this.resolveDownloadUrl(runtime, ctx.seq, ctx.abort.signal);
    if (this.isStaleRun(ctx.seq, ctx.abort.signal)) return null;

    this.emit({
      phase: "done",
      progressNorm: 1,
      etaSeconds: 0,
      framesEncoded: result.videoFrameCount,
      totalFrames: result.videoFrameCount,
      elapsedMs: Math.max(0, this.nowMs() - ctx.startedMs),
      errorMessage: null,
      result,
      downloadUrl,
      fileName: ctx.fileName,
    });
    return result;
  }

  private async resolveDownloadUrl(
    runtime: PreparedExportRuntime,
    seq: number,
    signal: AbortSignal,
  ): Promise<string | null> {
    if (runtime.getDownloadBlob === undefined) return null;
    const blob = await runtime.getDownloadBlob();
    if (blob === null) return null;
    const url = this.createObjectUrl(blob);
    if (this.isStaleRun(seq, signal)) {
      this.revokeObjectUrl(url);
      return null;
    }
    return url;
  }

  private isStaleRun(seq: number, signal: AbortSignal): boolean {
    return signal.aborted || seq !== this.runSequence;
  }

  private handleStartFailure(err: unknown, seq: number, signal: AbortSignal): null {
    if (seq !== this.runSequence) return null;
    if (isAbortFailure(err, signal)) {
      this.emit({ ...this.state, phase: "cancelled", etaSeconds: null, errorMessage: null });
      return null;
    }
    this.emit({
      ...this.state,
      phase: "error",
      etaSeconds: null,
      errorMessage: toErrorMessage(err),
    });
    return null;
  }

  private handlePipelineProgress(progress: ExportProgress, startedMs: number): void {
    const progressNorm = clampProgressNorm(progress.fraction);
    const elapsedMs = Math.max(0, progress.elapsedMs || this.nowMs() - startedMs);
    this.emit({
      ...this.state,
      phase: mapPipelinePhase(progress.phase),
      progressNorm,
      etaSeconds: computeEtaSeconds(progressNorm, elapsedMs),
      framesEncoded: progress.framesEncoded,
      totalFrames: progress.totalFrames,
      elapsedMs,
      errorMessage: null,
    });
  }

  private registerCleanup(cleanup: (() => void) | undefined): void {
    this.activeCleanup = cleanup ?? null;
  }

  private runActiveCleanup(): void {
    const cleanup = this.activeCleanup;
    this.activeCleanup = null;
    if (cleanup !== null) cleanup();
  }

  private revokeDownloadUrl(): void {
    const url = this.state.downloadUrl;
    if (url !== null) {
      this.state = { ...this.state, downloadUrl: null };
      this.revokeObjectUrl(url);
    }
  }

  private emit(next: ExportControllerState): void {
    this.state = next;
    this.onStateChange?.(next);
  }
}
