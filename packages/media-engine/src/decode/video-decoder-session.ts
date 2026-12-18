import { FLICKS_PER_SECOND, lookupSampleAtFlicks, type VfrSampleIndex } from "../ingest";
import {
  attachSeekAbortSignal,
  buildSeekReadyResult,
  closeDecodedFrameOnce,
  createBrowserWebCodecsDecoderFactory,
  createBrowserWebGpuDevicePort,
  createMediabunnyPacketSliceReader,
  createSeekState,
  type IMediabunnyPacketSink,
  pullChunkWithAbort,
  type SeekState,
  uploadFrameToCache,
  waitForDecodeDrain,
} from "./decoder-adapters";
import {
  computeTextureByteSize,
  DecoderSessionDisposedError,
  type DecodeSeekResult,
  type IDecodedFrameHandle,
  type IDpbHandleAuditor,
  type IEncodedPacketChunk,
  type IGpuFrameUploaderPort,
  type IPacketSliceReader,
  type IPacketSliceRequest,
  type ITextureCachePort,
  type ITextureLease,
  type IVideoDecoderPort,
  type MediaVariant,
  type TextureCacheKey,
  type TexturePixelFormat,
  type VideoDecoderFactory,
} from "./types";

export {
  createBrowserWebCodecsDecoderFactory,
  createBrowserWebGpuDevicePort,
  createMediabunnyPacketSliceReader,
  type IMediabunnyPacketSink,
};

/** Maximum forward packet delta allowed for intra-GOP cursor resume without keyframe reset. */
export const MAX_INTRA_GOP_FORWARD_PACKETS = 64;
/** Maximum trailing non-key packets fed to flush B-frame reorder queues without calling `flush()`. */
export const MAX_REORDER_LOOKAHEAD_PACKETS = 16;
/** Default upper bound in milliseconds for waiting on WebCodecs decoder drain. */
export const DEFAULT_DECODE_DRAIN_TIMEOUT_MS = 2_000;

const TIMESTAMP_MATCH_TOLERANCE_US = 1;

/** Configuration for `SeekableVideoDecoderSession`. */
export interface SeekableVideoDecoderSessionOptions {
  readonly assetSha256: string;
  readonly variant: MediaVariant;
  readonly index: VfrSampleIndex;
  readonly masterWidthPx: number;
  readonly masterHeightPx: number;
  readonly targetFormat: TexturePixelFormat;
  readonly decoderConfig: Record<string, unknown>;
  readonly packetReader: IPacketSliceReader;
  readonly createDecoder: VideoDecoderFactory;
  readonly gpuUploader: IGpuFrameUploaderPort;
  readonly textureCache: ITextureCachePort;
  readonly auditor?: IDpbHandleAuditor;
  readonly drainTimeoutMs?: number;
  readonly nowMs?: () => number;
}

/**
 * Bounded WebCodecs seek session with O(log N) keyframe jump, intra-GOP delta resume,
 * `+16` B-frame reorder lookahead, and strictly synchronous DPB-safe texture upload.
 */
export class SeekableVideoDecoderSession {
  private readonly cfg: SeekableVideoDecoderSessionOptions;
  private readonly drainTimeoutMs: number;
  private readonly nowMs: () => number;
  private targetFormat: TexturePixelFormat;
  private disposed = false;
  private activeDecoder: IVideoDecoderPort | null = null;
  private requiresKeyframe = true;
  private currentKeyframeIdx = -1;
  private lastDecodeIdx = -1;
  private lastPacketCursor: unknown = undefined;
  private seekGeneration = 0;
  private activeSeek: SeekState | null = null;

  public constructor(options: SeekableVideoDecoderSessionOptions) {
    computeTextureByteSize(options.masterWidthPx, options.masterHeightPx, options.targetFormat);
    const timeoutMs = options.drainTimeoutMs ?? DEFAULT_DECODE_DRAIN_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError(`drainTimeoutMs must be positive, received ${timeoutMs}`);
    }
    this.cfg = options;
    this.targetFormat = options.targetFormat;
    this.drainTimeoutMs = timeoutMs;
    this.nowMs = options.nowMs ?? (() => performance.now());
  }

  /** Updates the target pixel format (`rgba8unorm` vs `rgba16float`) for subsequent seeks. */
  public setTargetFormat(format: TexturePixelFormat): void {
    if (this.disposed) throw new DecoderSessionDisposedError();
    this.targetFormat = format;
  }

  /** Invalidates GPU uploader pipelines and cached textures after a WebGPU `device.lost` event. */
  public invalidateGpuState(): void {
    this.cfg.gpuUploader.invalidateDeviceResources();
    this.cfg.textureCache.invalidateAll();
  }

  /** Seeks to the displayable frame at `targetFlicks`, returning a pinned GPU texture lease. */
  public async seekAtFlicks(targetFlicks: number, signal?: AbortSignal): Promise<DecodeSeekResult> {
    if (this.disposed) throw new DecoderSessionDisposedError();
    const startMs = this.nowMs();
    this.seekGeneration += 1;
    if (this.activeSeek !== null) this.failOrAbortSeek(this.activeSeek, null);
    if (signal?.aborted) return { status: "aborted" };

    const lookup = lookupSampleAtFlicks(this.cfg.index, targetFlicks);
    if (lookup === null) throw new Error("No displayable video frame in VfrSampleIndex");
    const { entry, keyframeEntry } = lookup;
    const cacheKey: TextureCacheKey = {
      assetSha256: this.cfg.assetSha256,
      variant: this.cfg.variant,
      ptsFlicks: entry.ptsFlicks,
      format: this.targetFormat,
    };
    const hit = this.cfg.textureCache.getAndPin(cacheKey);
    if (hit !== null) {
      return buildSeekReadyResult(hit, cacheKey, entry.ptsFlicks, true, 0, this.nowMs() - startMs);
    }

    this.cfg.textureCache.evictToFit(
      computeTextureByteSize(this.cfg.masterWidthPx, this.cfg.masterHeightPx, this.targetFormat),
    );
    const seek = createSeekState({
      generation: this.seekGeneration,
      cacheKey,
      targetIdx: entry.decodeIndex,
      keyframeIdx: entry.keyframeDecodeIndex,
      keyframePtsSec: (keyframeEntry ?? entry).ptsFlicks / FLICKS_PER_SECOND,
      matchedPtsFlicks: entry.ptsFlicks,
      startMs,
    });
    attachSeekAbortSignal(seek, signal, () => this.failOrAbortSeek(seek, null));
    this.activeSeek = seek;
    void this.drivePipeline(seek);
    return seek.promise;
  }

  /** Disposes the decoder session, aborting any active seek and closing the active decoder. */
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.activeSeek !== null) this.failOrAbortSeek(this.activeSeek, null);
    if (this.activeDecoder !== null) {
      if (this.activeDecoder.state !== "closed") this.activeDecoder.close();
      this.activeDecoder = null;
    }
    this.clearCursorState();
  }

  private clearCursorState(): void {
    this.requiresKeyframe = true;
    this.currentKeyframeIdx = -1;
    this.lastDecodeIdx = -1;
    this.lastPacketCursor = undefined;
  }

  private markSettled(seek: SeekState): boolean {
    if (seek.settled) return false;
    seek.settled = true;
    if (this.activeSeek === seek) this.activeSeek = null;
    seek.cleanupAbort?.();
    seek.cleanupAbort = null;
    seek.onDrainWake?.();
    return true;
  }

  private settleReady(seek: SeekState, lease: ITextureLease, cacheHit: boolean): void {
    if (!this.markSettled(seek)) {
      lease.release();
      return;
    }
    seek.resolvePromise(
      buildSeekReadyResult(
        lease,
        seek.cacheKey,
        seek.matchedPtsFlicks,
        cacheHit,
        seek.decodedPacketCount,
        this.nowMs() - seek.startMs,
      ),
    );
  }

  private failOrAbortSeek(seek: SeekState, err: unknown): void {
    if (!this.markSettled(seek)) return;
    seek.controller.abort();
    if (err === null) {
      if (this.activeDecoder !== null && this.activeDecoder.state !== "closed")
        this.activeDecoder.reset();
      this.clearCursorState();
      seek.resolvePromise({ status: "aborted" });
      return;
    }
    this.clearCursorState();
    seek.rejectPromise(err instanceof Error ? err : new Error(String(err)));
  }

  private prepareDecoderAndSlice(seek: SeekState): {
    readonly decoder: IVideoDecoderPort;
    readonly request: IPacketSliceRequest;
  } {
    const canResume =
      !this.requiresKeyframe &&
      this.activeDecoder !== null &&
      this.activeDecoder.state !== "closed" &&
      seek.keyframeIdx === this.currentKeyframeIdx &&
      seek.targetIdx > this.lastDecodeIdx &&
      seek.targetIdx - this.lastDecodeIdx <= MAX_INTRA_GOP_FORWARD_PACKETS &&
      this.lastPacketCursor !== undefined;
    if (canResume && this.activeDecoder !== null) {
      const startDecodeIndex = this.lastDecodeIdx + 1;
      return {
        decoder: this.activeDecoder,
        request: {
          keyframePtsSec: seek.keyframePtsSec,
          startDecodeIndex,
          targetDecodeIndex: seek.targetIdx,
          maxPackets: seek.targetIdx - startDecodeIndex + 1 + MAX_REORDER_LOOKAHEAD_PACKETS,
          resumeFromCursor: this.lastPacketCursor,
        },
      };
    }
    if (this.activeDecoder === null || this.activeDecoder.state === "closed") {
      const ref = this.cfg.createDecoder({
        output: (f) => this.handleDecodedFrame(f, ref),
        error: (e) => this.handleDecoderError(e, ref),
      });
      this.activeDecoder = ref;
    } else {
      this.activeDecoder.reset();
    }
    this.activeDecoder.configure(this.cfg.decoderConfig);
    this.requiresKeyframe = false;
    this.currentKeyframeIdx = seek.keyframeIdx;
    this.lastDecodeIdx = -1;
    this.lastPacketCursor = undefined;
    const startDecodeIndex = seek.keyframeIdx >= 0 ? seek.keyframeIdx : seek.targetIdx;
    return {
      decoder: this.activeDecoder,
      request: {
        keyframePtsSec: seek.keyframePtsSec,
        startDecodeIndex,
        targetDecodeIndex: seek.targetIdx,
        maxPackets: seek.targetIdx - startDecodeIndex + 1 + MAX_REORDER_LOOKAHEAD_PACKETS,
      },
    };
  }

  private async feedTarget(
    decoder: IVideoDecoderPort,
    seek: SeekState,
    iter: AsyncIterator<IEncodedPacketChunk>,
    maxPackets: number,
  ) {
    for (let step = 0; step < maxPackets; step += 1) {
      const chunk = await pullChunkWithAbort(iter, seek);
      if (chunk === null) return;
      if (chunk.decodeIndex === seek.targetIdx) seek.targetChunkTimestampUs = chunk.timestampUs;
      this.decodeAndAdvance(decoder, seek, chunk);
      if (chunk.decodeIndex >= seek.targetIdx) return;
    }
  }

  private async feedLookahead(
    decoder: IVideoDecoderPort,
    seek: SeekState,
    iter: AsyncIterator<IEncodedPacketChunk>,
  ) {
    for (let step = 0; step < MAX_REORDER_LOOKAHEAD_PACKETS && !seek.settled; step += 1) {
      const chunk = await pullChunkWithAbort(iter, seek);
      if (chunk === null || chunk.type === "key") return;
      this.decodeAndAdvance(decoder, seek, chunk);
      await waitForDecodeDrain(decoder, seek, this.drainTimeoutMs);
    }
  }

  private async drivePipeline(seek: SeekState): Promise<void> {
    let iter: AsyncIterator<IEncodedPacketChunk> | null = null;
    try {
      const { decoder, request } = this.prepareDecoderAndSlice(seek);
      iter = this.cfg.packetReader
        .readPacketSlice(request, seek.controller.signal)
        [Symbol.asyncIterator]();
      await this.feedTarget(decoder, seek, iter, request.maxPackets);
      await waitForDecodeDrain(decoder, seek, this.drainTimeoutMs);
      await this.feedLookahead(decoder, seek, iter);
      if (!seek.settled && !seek.controller.signal.aborted && decoder.state !== "closed") {
        this.clearCursorState();
        await decoder.flush();
        await waitForDecodeDrain(decoder, seek, this.drainTimeoutMs);
      }
      if (!seek.settled) {
        const err = seek.controller.signal.aborted
          ? null
          : new Error(`Target video frame not emitted at ${seek.targetIdx}.`);
        this.failOrAbortSeek(seek, err);
      }
    } catch (err) {
      this.failOrAbortSeek(seek, seek.controller.signal.aborted ? null : err);
    } finally {
      await iter?.return?.().catch(() => undefined);
    }
  }

  private decodeAndAdvance(
    decoder: IVideoDecoderPort,
    seek: SeekState,
    chunk: IEncodedPacketChunk,
  ): void {
    if (seek.settled || seek.controller.signal.aborted) return;
    decoder.decode(chunk);
    this.lastDecodeIdx = chunk.decodeIndex;
    this.lastPacketCursor = chunk.cursorToken;
    seek.decodedPacketCount += 1;
  }

  private isMatchingTargetFrame(
    frame: IDecodedFrameHandle,
    decoderRef: IVideoDecoderPort,
    seek: SeekState | null,
  ): seek is SeekState {
    return (
      !this.disposed &&
      this.activeDecoder === decoderRef &&
      seek !== null &&
      !seek.settled &&
      !seek.controller.signal.aborted &&
      seek.generation === this.seekGeneration &&
      seek.targetChunkTimestampUs !== null &&
      Number.isFinite(frame.timestamp) &&
      Math.abs(frame.timestamp - seek.targetChunkTimestampUs) <= TIMESTAMP_MATCH_TOLERANCE_US
    );
  }

  private handleDecodedFrame(frame: IDecodedFrameHandle, decoderRef: IVideoDecoderPort): void {
    const frameState = { closed: false };
    try {
      this.cfg.auditor?.onFrameOpen(frame);
      const seek = this.activeSeek;
      if (!this.isMatchingTargetFrame(frame, decoderRef, seek)) {
        closeDecodedFrameOnce(frame, this.cfg.auditor, frameState);
        return;
      }
      const existing = this.cfg.textureCache.getAndPin(seek.cacheKey);
      if (existing !== null) {
        closeDecodedFrameOnce(frame, this.cfg.auditor, frameState);
        this.settleReady(seek, existing, true);
        return;
      }
      const lease = uploadFrameToCache({
        frame,
        cacheKey: seek.cacheKey,
        fallbackWidthPx: this.cfg.masterWidthPx,
        fallbackHeightPx: this.cfg.masterHeightPx,
        textureCache: this.cfg.textureCache,
        gpuUploader: this.cfg.gpuUploader,
        auditor: this.cfg.auditor,
        markFrameClosed: () => {
          frameState.closed = true;
        },
      });
      this.settleReady(seek, lease, false);
    } catch (err) {
      try {
        closeDecodedFrameOnce(frame, this.cfg.auditor, frameState);
      } catch {
        /* Never throw from synchronous output(frame). */
      }
      if (
        this.activeSeek !== null &&
        this.activeDecoder === decoderRef &&
        !this.activeSeek.settled
      ) {
        this.failOrAbortSeek(this.activeSeek, err);
      }
    }
  }

  private handleDecoderError(err: unknown, decoderRef: IVideoDecoderPort): void {
    if (this.disposed || this.activeDecoder !== decoderRef) return;
    this.clearCursorState();
    if (this.activeSeek !== null && !this.activeSeek.settled)
      this.failOrAbortSeek(this.activeSeek, err);
  }
}
