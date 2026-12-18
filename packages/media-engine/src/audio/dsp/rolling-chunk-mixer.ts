import {
  type AudioStemClipSpec,
  type AudioStemRole,
  DEFAULT_CHUNK_DURATION_SEC,
  DEFAULT_SAMPLE_RATE_HZ,
  type IChunkAudioDecoderPort,
  type IDuckingProcessorPort,
  MAX_CHUNK_DURATION_SEC,
  MIN_CHUNK_DURATION_SEC,
  type StereoPcmChunk,
} from "./types";

/** Constructor configuration for `RollingChunkAudioMixer`. */
export interface RollingChunkAudioMixerOptions {
  readonly decoder: IChunkAudioDecoderPort;
  readonly ducker: IDuckingProcessorPort;
  readonly sampleRateHz?: number;
  readonly chunkDurationSec?: number;
}

/** Per-window request parameters for `RollingChunkAudioMixer.mixWindowAtFrame()`. */
export interface MixWindowAtFrameParams {
  readonly startFrame: number;
  readonly frameCount: number;
  /** Full active timeline stem list (never a pre-filtered subset, to prevent sink thrashing). */
  readonly stems: readonly AudioStemClipSpec[];
  readonly duckingEnabled: boolean;
  readonly signal?: AbortSignal;
}

interface BusPair {
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/** Clamp rolling chunk duration in seconds strictly to `[MIN_CHUNK_DURATION_SEC, MAX_CHUNK_DURATION_SEC]`. */
export function clampChunkDurationSec(rawSec?: number): number {
  if (rawSec === undefined || !Number.isFinite(rawSec)) {
    return DEFAULT_CHUNK_DURATION_SEC;
  }
  return Math.min(MAX_CHUNK_DURATION_SEC, Math.max(MIN_CHUNK_DURATION_SEC, rawSec));
}

function assertNonNegativeIntFrame(frameOffset: number, label: string): void {
  if (!Number.isInteger(frameOffset) || frameOffset < 0) {
    throw new RangeError(
      `${label} must be a non-negative integer frame offset, got ${frameOffset}`,
    );
  }
}

function assertPositiveFiniteRate(sampleRateHz: number): void {
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be a positive finite number, got ${sampleRateHz}`);
  }
}

/**
 * Rolling 2–4 s stereo chunk mixer coordinating cached stem decoding, lookahead
 * soft-knee ducking, and reusable staging buffers with zero per-window buffer allocation.
 */
export class RollingChunkAudioMixer {
  public readonly sampleRateHz: number;
  public readonly chunkDurationSec: number;
  public readonly windowFrames: number;

  private readonly decoder: IChunkAudioDecoderPort;
  private readonly ducker: IDuckingProcessorPort;
  private readonly lookaheadFrames: number;

  private readonly voiceSumLeft: Float32Array;
  private readonly voiceSumRight: Float32Array;
  private readonly musicSumLeft: Float32Array;
  private readonly musicSumRight: Float32Array;
  private readonly scratchLeft: Float32Array;
  private readonly scratchRight: Float32Array;
  private readonly mixLeft: Float32Array;
  private readonly mixRight: Float32Array;

  private expectedNextFrame: number | null = null;

  public constructor(options: RollingChunkAudioMixerOptions) {
    const sampleRateHz = options.sampleRateHz ?? DEFAULT_SAMPLE_RATE_HZ;
    assertPositiveFiniteRate(sampleRateHz);
    assertNonNegativeIntFrame(options.ducker.lookaheadFrames, "ducker.lookaheadFrames");

    this.decoder = options.decoder;
    this.ducker = options.ducker;
    this.sampleRateHz = sampleRateHz;
    this.chunkDurationSec = clampChunkDurationSec(options.chunkDurationSec);
    this.windowFrames = Math.round(this.chunkDurationSec * this.sampleRateHz);
    this.lookaheadFrames = options.ducker.lookaheadFrames;

    const voiceBufferFrames = this.windowFrames + this.lookaheadFrames;
    this.voiceSumLeft = new Float32Array(voiceBufferFrames);
    this.voiceSumRight = new Float32Array(voiceBufferFrames);
    this.musicSumLeft = new Float32Array(this.windowFrames);
    this.musicSumRight = new Float32Array(this.windowFrames);
    this.scratchLeft = new Float32Array(voiceBufferFrames);
    this.scratchRight = new Float32Array(voiceBufferFrames);
    this.mixLeft = new Float32Array(this.windowFrames);
    this.mixRight = new Float32Array(this.windowFrames);
  }

  /** Reset ducking envelope continuity and prime the expected next timeline frame after a seek. */
  public seekToFrame(frameOffset: number): void {
    assertNonNegativeIntFrame(frameOffset, "frameOffset");
    this.expectedNextFrame = frameOffset;
    this.ducker.reset();
  }

  /** Release cached decoder track sinks held by the underlying audio decoder port. */
  public dispose(): void {
    this.decoder.dispose();
  }

  /**
   * Mix one rolling stereo PCM window backed by this mixer's reusable staging buffers.
   *
   * `params.stems` MUST be the full active timeline stem list so `evictUnusedStems()`
   * never thrashes open track sinks on pre-filtered window subsets.
   * Errors from decoding propagate loudly and are never masked with silence.
   */
  public async mixWindowAtFrame(params: MixWindowAtFrameParams): Promise<StereoPcmChunk> {
    assertNonNegativeIntFrame(params.startFrame, "startFrame");
    const clampedFrameCount = this.clampFrameCount(params.frameCount);

    if (this.expectedNextFrame !== null && params.startFrame !== this.expectedNextFrame) {
      this.ducker.reset();
    }

    this.evictStaleStems(params.stems);
    this.zeroActiveSlices(clampedFrameCount);

    let hasMusic = false;
    for (let i = 0; i < params.stems.length; i += 1) {
      const clip = params.stems[i];
      if (clip === undefined) {
        continue;
      }
      const overlappedMusic = await this.accumulateStemClip(
        clip,
        params.startFrame,
        clampedFrameCount,
        params.signal,
      );
      if (overlappedMusic) {
        hasMusic = true;
      }
    }

    if (params.duckingEnabled) {
      this.runDuckingStage(hasMusic, clampedFrameCount);
    }
    this.sumBusesIntoMix(clampedFrameCount);
    this.expectedNextFrame = params.startFrame + clampedFrameCount;

    return {
      left: this.mixLeft,
      right: this.mixRight,
      frameCount: clampedFrameCount,
      startFrame: params.startFrame,
      sampleRateHz: this.sampleRateHz,
    };
  }

  private clampFrameCount(rawFrameCount: number): number {
    if (!Number.isFinite(rawFrameCount)) {
      throw new RangeError(`frameCount must be a finite number, got ${rawFrameCount}`);
    }
    return Math.min(this.windowFrames, Math.max(0, Math.trunc(rawFrameCount)));
  }

  private evictStaleStems(stems: readonly AudioStemClipSpec[]): void {
    const activeStemIds = new Set<string>();
    for (let i = 0; i < stems.length; i += 1) {
      const clip = stems[i];
      if (clip !== undefined) {
        activeStemIds.add(clip.stemId);
      }
    }
    this.decoder.evictUnusedStems(activeStemIds);
  }

  private zeroActiveSlices(frameCount: number): void {
    const voiceActiveFrames = frameCount + this.lookaheadFrames;
    this.voiceSumLeft.fill(0, 0, voiceActiveFrames);
    this.voiceSumRight.fill(0, 0, voiceActiveFrames);
    this.musicSumLeft.fill(0, 0, frameCount);
    this.musicSumRight.fill(0, 0, frameCount);
    // `other` stems accumulate directly into mixLeft/mixRight without ducking.
    this.mixLeft.fill(0, 0, frameCount);
    this.mixRight.fill(0, 0, frameCount);
  }

  private selectBusPair(role: AudioStemRole): BusPair {
    if (role === "voice") {
      return { left: this.voiceSumLeft, right: this.voiceSumRight };
    }
    if (role === "music") {
      return { left: this.musicSumLeft, right: this.musicSumRight };
    }
    return { left: this.mixLeft, right: this.mixRight };
  }

  private async accumulateStemClip(
    clip: AudioStemClipSpec,
    windowStartFrame: number,
    windowFrameCount: number,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const windowEndFrame =
      clip.role === "voice"
        ? windowStartFrame + windowFrameCount + this.lookaheadFrames
        : windowStartFrame + windowFrameCount;
    const overlapStartFrame = Math.max(windowStartFrame, clip.timelineStartFrame);
    const overlapEndFrame = Math.min(windowEndFrame, clip.timelineStartFrame + clip.frameCount);
    if (overlapEndFrame <= overlapStartFrame) {
      return false;
    }

    const overlapFrames = overlapEndFrame - overlapStartFrame;
    const destOffsetFrames = overlapStartFrame - windowStartFrame;
    const sourceStartFrame = clip.sourceStartFrame + (overlapStartFrame - clip.timelineStartFrame);

    this.scratchLeft.fill(0, 0, overlapFrames);
    this.scratchRight.fill(0, 0, overlapFrames);
    await this.decoder.decodeStereoWindow({
      stemId: clip.stemId,
      source: clip.source,
      sourceStartFrame,
      frameCount: overlapFrames,
      targetSampleRateHz: this.sampleRateHz,
      targetLeft: this.scratchLeft,
      targetRight: this.scratchRight,
      targetOffset: 0,
      signal,
    });

    const bus = this.selectBusPair(clip.role);
    const gainLinear = clip.gainLinear ?? 1;
    // Apply gain before sidechain detection so muted voice clips never duck music.
    for (let i = 0; i < overlapFrames; i += 1) {
      const destIndex = destOffsetFrames + i;
      bus.left[destIndex] = (bus.left[destIndex] ?? 0) + gainLinear * (this.scratchLeft[i] ?? 0);
      bus.right[destIndex] = (bus.right[destIndex] ?? 0) + gainLinear * (this.scratchRight[i] ?? 0);
    }

    return clip.role === "music";
  }

  private runDuckingStage(hasMusic: boolean, frameCount: number): void {
    if (hasMusic) {
      this.ducker.applyDuckingInPlace({
        musicLeft: this.musicSumLeft,
        musicRight: this.musicSumRight,
        sidechainLeft: this.voiceSumLeft,
        sidechainRight: this.voiceSumRight,
        frameCount,
      });
      return;
    }
    this.ducker.advanceEnvelopeOnly(this.voiceSumLeft, this.voiceSumRight, frameCount);
  }

  private sumBusesIntoMix(frameCount: number): void {
    for (let i = 0; i < frameCount; i += 1) {
      this.mixLeft[i] =
        (this.mixLeft[i] ?? 0) + (this.voiceSumLeft[i] ?? 0) + (this.musicSumLeft[i] ?? 0);
      this.mixRight[i] =
        (this.mixRight[i] ?? 0) + (this.voiceSumRight[i] ?? 0) + (this.musicSumRight[i] ?? 0);
    }
  }
}
