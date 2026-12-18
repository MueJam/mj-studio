import {
  accumulatePlaneToStereo,
  createMediabunnyAudioBackend,
  rethrowDecodeError,
  throwIfAborted,
} from "./audio-backend";
import {
  AUDIO_DECODE_MARGIN_SEC,
  AudioDecodeError,
  type AudioSampleHandle,
  type DecodeAudioWindowParams,
  type IAudioDecoderBackend,
  type IAudioHandleAuditor,
  type IChunkAudioDecoderPort,
  type IOpenAudioTrackSink,
} from "./types";

export { accumulatePlaneToStereo, createMediabunnyAudioBackend };

const DEFAULT_SCRATCH_FRAMES = 4096;
const DEFAULT_MAX_SAMPLES_PER_WINDOW = 100_000;

interface CachedStemSink {
  readonly source: Blob;
  readonly open: IOpenAudioTrackSink;
}

interface PrevPacketSampleState {
  prevLeft: number;
  prevRight: number;
  prevEndSec: number;
  hasPrev: boolean;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function assertNonNegativeInt(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}.`);
  }
}

function validateDecodeParams(params: DecodeAudioWindowParams): void {
  const targetOffset = params.targetOffset ?? 0;
  if (!Number.isFinite(params.targetSampleRateHz) || params.targetSampleRateHz <= 0) {
    throw new RangeError(`targetSampleRateHz must be > 0, got ${params.targetSampleRateHz}.`);
  }
  assertNonNegativeInt(params.sourceStartFrame, "sourceStartFrame");
  assertNonNegativeInt(params.frameCount, "frameCount");
  assertNonNegativeInt(targetOffset, "targetOffset");
  const requiredLen = targetOffset + params.frameCount;
  if (params.targetLeft.length < requiredLen || params.targetRight.length < requiredLen) {
    throw new RangeError(`targetLeft/targetRight length must be >= ${requiredLen}.`);
  }
  const cap = params.maxSamplesPerWindow;
  if (cap !== undefined && (!Number.isInteger(cap) || cap < 1)) {
    throw new RangeError(`maxSamplesPerWindow must be a positive integer, got ${cap}.`);
  }
}

function validateSampleMetadata(sample: AudioSampleHandle, stemId: string, start: number): void {
  const { sampleRate, timestampSec, durationSec, numberOfFrames, numberOfChannels } = sample;
  const valid =
    Number.isFinite(sampleRate) &&
    sampleRate > 0 &&
    Number.isFinite(timestampSec) &&
    Number.isFinite(durationSec) &&
    Number.isInteger(numberOfFrames) &&
    numberOfFrames >= 0 &&
    Number.isInteger(numberOfChannels) &&
    numberOfChannels >= 0;
  if (!valid) {
    throw new AudioDecodeError(stemId, start, "Malformed audio sample metadata.");
  }
}

function interpolateSampleAt(
  srcPos: number,
  srcFrames: number,
  sampleLeft: Float32Array,
  sampleRight: Float32Array,
  prev: PrevPacketSampleState,
  isContiguous: boolean,
): readonly [number, number] | null {
  if (isContiguous && srcPos > -1 && srcPos < 0) {
    const frac = srcPos + 1;
    return [
      lerp(prev.prevLeft, sampleLeft[0] ?? 0, frac),
      lerp(prev.prevRight, sampleRight[0] ?? 0, frac),
    ];
  }
  if (srcPos >= 0 && srcPos <= srcFrames - 1) {
    const idx0 = Math.floor(srcPos);
    const idx1 = Math.min(idx0 + 1, srcFrames - 1);
    const frac = srcPos - idx0;
    const l0 = sampleLeft[idx0] ?? 0;
    const r0 = sampleRight[idx0] ?? 0;
    return [lerp(l0, sampleLeft[idx1] ?? l0, frac), lerp(r0, sampleRight[idx1] ?? r0, frac)];
  }
  return null;
}

function resamplePacketIntoWindow(
  sample: AudioSampleHandle,
  sampleLeft: Float32Array,
  sampleRight: Float32Array,
  prev: PrevPacketSampleState,
  params: DecodeAudioWindowParams,
): number {
  const srcRateHz = sample.sampleRate;
  const srcFrames = sample.numberOfFrames;
  const targetOffset = params.targetOffset ?? 0;
  const isContiguous =
    prev.hasPrev && Math.abs(sample.timestampSec - prev.prevEndSec) <= 1.5 / srcRateHz;
  const minSrcPos = isContiguous ? -1 : 0;
  const firstFrame = Math.max(
    params.sourceStartFrame,
    Math.floor((sample.timestampSec + minSrcPos / srcRateHz) * params.targetSampleRateHz),
  );
  const lastFrameExclusive = Math.min(
    params.sourceStartFrame + params.frameCount,
    Math.ceil((sample.timestampSec + (srcFrames - 1) / srcRateHz) * params.targetSampleRateHz) + 1,
  );
  let writtenFrames = 0;

  for (let outFrame = firstFrame; outFrame < lastFrameExclusive; outFrame += 1) {
    const srcPos = (outFrame / params.targetSampleRateHz - sample.timestampSec) * srcRateHz;
    const pair = interpolateSampleAt(
      srcPos,
      srcFrames,
      sampleLeft,
      sampleRight,
      prev,
      isContiguous,
    );
    if (pair === null) continue;
    const outIdx = targetOffset + (outFrame - params.sourceStartFrame);
    params.targetLeft[outIdx] = pair[0];
    params.targetRight[outIdx] = pair[1];
    writtenFrames += 1;
  }
  return writtenFrames;
}

/**
 * Cached-sink streaming audio decoder folding multi-channel `f32-planar` packets into
 * caller-owned stereo staging buffers with packet-seam-continuous resampling.
 */
export class ChunkAudioDecoder implements IChunkAudioDecoderPort {
  private readonly backend: IAudioDecoderBackend;
  private readonly auditor?: IAudioHandleAuditor;
  private readonly sinkCache = new Map<string, CachedStemSink>();
  private planeScratch = new Float32Array(DEFAULT_SCRATCH_FRAMES);
  private sampleLeft = new Float32Array(DEFAULT_SCRATCH_FRAMES);
  private sampleRight = new Float32Array(DEFAULT_SCRATCH_FRAMES);

  public constructor(backend?: IAudioDecoderBackend, auditor?: IAudioHandleAuditor) {
    this.backend = backend ?? createMediabunnyAudioBackend();
    this.auditor = auditor;
  }

  public async decodeStereoWindow(params: DecodeAudioWindowParams): Promise<number> {
    validateDecodeParams(params);
    throwIfAborted(params.signal);
    const targetOffset = params.targetOffset ?? 0;
    if (params.frameCount === 0) return 0;
    params.targetLeft.fill(0, targetOffset, targetOffset + params.frameCount);
    params.targetRight.fill(0, targetOffset, targetOffset + params.frameCount);
    try {
      const entry = await this.getOrOpenSink(params.stemId, params.source, params.signal);
      if (entry.open.sink === null) return 0;
      return await this.consumeWindowSamples(entry.open.sink, params);
    } catch (error) {
      rethrowDecodeError(error, params);
    }
  }

  public evictUnusedStems(activeStemIds: ReadonlySet<string>): void {
    for (const [stemId, entry] of this.sinkCache.entries()) {
      if (!activeStemIds.has(stemId)) {
        entry.open.dispose();
        this.sinkCache.delete(stemId);
      }
    }
  }

  public dispose(): void {
    for (const entry of this.sinkCache.values()) entry.open.dispose();
    this.sinkCache.clear();
  }

  private async getOrOpenSink(
    stemId: string,
    source: Blob,
    signal?: AbortSignal,
  ): Promise<CachedStemSink> {
    const existing = this.sinkCache.get(stemId);
    if (existing !== undefined) {
      if (existing.source === source) return existing;
      existing.open.dispose();
      this.sinkCache.delete(stemId);
    }
    const entry: CachedStemSink = {
      source,
      open: await this.backend.openTrackSink(source, signal),
    };
    this.sinkCache.set(stemId, entry);
    return entry;
  }

  private ensureScratchCapacity(frameCount: number): void {
    if (frameCount <= this.planeScratch.length) return;
    const nextCap = Math.max(frameCount, this.planeScratch.length * 2);
    this.planeScratch = new Float32Array(nextCap);
    this.sampleLeft = new Float32Array(nextCap);
    this.sampleRight = new Float32Array(nextCap);
  }

  private processSample(
    sample: AudioSampleHandle,
    prev: PrevPacketSampleState,
    params: DecodeAudioWindowParams,
  ): number {
    validateSampleMetadata(sample, params.stemId, params.sourceStartFrame);
    if (sample.numberOfChannels === 0 || sample.numberOfFrames === 0) return 0;
    if (sample.timestampSec + sample.durationSec <= 0) return 0;
    const n = sample.numberOfFrames;
    this.ensureScratchCapacity(n);
    this.sampleLeft.fill(0, 0, n);
    this.sampleRight.fill(0, 0, n);
    const planeView = this.planeScratch.subarray(0, n);
    for (let planeIndex = 0; planeIndex < sample.numberOfChannels; planeIndex += 1) {
      sample.copyTo(planeView, { planeIndex, format: "f32-planar" });
      accumulatePlaneToStereo(
        planeIndex,
        sample.numberOfChannels,
        planeView,
        n,
        this.sampleLeft,
        this.sampleRight,
      );
    }
    const written = resamplePacketIntoWindow(
      sample,
      this.sampleLeft,
      this.sampleRight,
      prev,
      params,
    );
    prev.prevLeft = this.sampleLeft[n - 1] ?? 0;
    prev.prevRight = this.sampleRight[n - 1] ?? 0;
    prev.prevEndSec = sample.timestampSec + n / sample.sampleRate;
    prev.hasPrev = true;
    return written;
  }

  private async consumeWindowSamples(
    sink: NonNullable<IOpenAudioTrackSink["sink"]>,
    params: DecodeAudioWindowParams,
  ): Promise<number> {
    const startSec = params.sourceStartFrame / params.targetSampleRateHz;
    const endSec = (params.sourceStartFrame + params.frameCount) / params.targetSampleRateHz;
    const queryStartSec = Math.max(0, startSec - AUDIO_DECODE_MARGIN_SEC);
    const queryEndSec = endSec + AUDIO_DECODE_MARGIN_SEC;
    const sampleLimit = params.maxSamplesPerWindow ?? DEFAULT_MAX_SAMPLES_PER_WINDOW;
    const prev: PrevPacketSampleState = {
      prevLeft: 0,
      prevRight: 0,
      prevEndSec: 0,
      hasPrev: false,
    };
    const iterator = sink.samples(queryStartSec, queryEndSec)[Symbol.asyncIterator]();
    let sampleCount = 0;
    let totalWrittenFrames = 0;
    try {
      while (sampleCount < sampleLimit) {
        throwIfAborted(params.signal);
        const next = await iterator.next();
        if (next.done) break;
        const sample = next.value;
        sampleCount += 1;
        this.auditor?.onAudioOpen(sample);
        try {
          throwIfAborted(params.signal);
          totalWrittenFrames += this.processSample(sample, prev, params);
        } finally {
          sample.close();
          this.auditor?.onAudioClose(sample);
        }
      }
      return totalWrittenFrames;
    } finally {
      await iterator.return?.();
    }
  }
}
