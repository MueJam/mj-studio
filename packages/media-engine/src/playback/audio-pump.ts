import { validateSpeedMultiplier } from "./pts-slaver";
import type { IAudioMixerPort, IAudioSabProducerPort, StereoPcmChunk } from "./types";
import { isWsolaAudibleSpeed, WsolaTimeStretcher } from "./wsola-stretch";

const DEFAULT_OUT_BUF_FRAMES = 8_192;
const DEFAULT_MAX_PULL_SOURCE_FRAMES = 16_384;
const MAX_PUMP_ITERATIONS = 16;

export interface AudioStreamPumpOptions {
  readonly producer: IAudioSabProducerPort;
  readonly mixer: IAudioMixerPort;
  readonly speedMultiplier?: number;
  readonly outputBufferFrames?: number;
}

export interface AudioPumpCursors {
  readonly epoch: number;
  /** Source media frame cursor advanced strictly by `consumedInputFrames`. */
  readonly sourceReadFrame: number;
  /** Timeline/SAB output frame cursor advanced strictly by frames accepted by `writeChunk()`. */
  readonly sabOutputFrame: number;
  readonly pendingFrames: number;
}

/**
 * Epoch-safe Media Worker audio pump coordinating `T-015` mixer -> `WsolaTimeStretcher`
 * -> partial `writeChunk()` into `T-016`'s stereo SAB/MessagePort producer.
 *
 * Strictly separates `sourceReadFrame` from `sabOutputFrame` so stretched playback (`!= 1.0x`)
 * never drifts from audio-master video PTS, and mutes cleanly outside WSOLA's audible range.
 */
export class AudioStreamPump {
  private readonly producer: IAudioSabProducerPort;
  private readonly mixer: IAudioMixerPort;
  private readonly stretcher: WsolaTimeStretcher;
  private readonly outL: Float32Array;
  private readonly outR: Float32Array;
  private speedMultiplier = 1.0;
  private mutedForExtremeSpeed = false;

  private lastProducerEpoch = -1;
  private sourceReadFrame = 0;
  private exactDeliveredSourceFrame = 0;
  private sabOutputFrame = 0;
  private pendingFrames = 0;
  private pendingOffset = 0;
  private inFlightAbort: AbortController | null = null;

  public constructor(options: AudioStreamPumpOptions) {
    this.producer = options.producer;
    this.mixer = options.mixer;
    const outSize = options.outputBufferFrames ?? DEFAULT_OUT_BUF_FRAMES;
    this.outL = new Float32Array(outSize);
    this.outR = new Float32Array(outSize);
    this.stretcher = new WsolaTimeStretcher(1.0);
    this.setSpeedMultiplier(options.speedMultiplier ?? 1.0);
  }

  public isAudioMutedForExtremeSpeed(): boolean {
    return this.mutedForExtremeSpeed;
  }

  public setSpeedMultiplier(speed: number): void {
    const valid = validateSpeedMultiplier(speed);
    if (valid === this.speedMultiplier) return;
    // Snap sourceReadFrame strictly to exact delivered SAB sample position (0 skip/drift across 0.0625x..64x).
    this.sourceReadFrame = Math.max(0, Math.round(this.exactDeliveredSourceFrame));
    this.pendingFrames = 0;
    this.pendingOffset = 0;
    this.speedMultiplier = valid;
    if (isWsolaAudibleSpeed(valid)) {
      this.mutedForExtremeSpeed = false;
      this.stretcher.setConstantSpeed(valid);
    } else {
      this.mutedForExtremeSpeed = true;
      this.stretcher.reset();
    }
  }

  public getCursors(): AudioPumpCursors {
    return {
      epoch: this.lastProducerEpoch,
      sourceReadFrame: this.sourceReadFrame,
      sabOutputFrame: this.sabOutputFrame,
      pendingFrames: Math.max(0, this.pendingFrames - this.pendingOffset),
    };
  }

  /** Pumps available free space into the SAB ring, honoring epoch bumps immediately. */
  public pump(seekOriginSourceFrame: number, seekOriginTimelineFrame?: number): number {
    const targetEpoch = this.producer.getTargetEpoch();
    if (targetEpoch !== this.lastProducerEpoch) {
      this.handleEpochTransition(targetEpoch, seekOriginSourceFrame, seekOriginTimelineFrame);
    }

    let totalWritten = 0;
    const initialFreeFrames = Math.max(0, this.producer.getFreeFrames());
    for (let iter = 0; iter < MAX_PUMP_ITERATIONS; iter += 1) {
      if (this.producer.getFreeFrames() <= 0 || totalWritten >= initialFreeFrames) break;
      const wrote = this.pumpOneStep();
      totalWritten += wrote;
      if (wrote === 0) break;
    }
    return totalWritten;
  }

  private pumpOneStep(): number {
    if (this.pendingOffset < this.pendingFrames) {
      const drained = this.drainPending();
      if (drained === 0 || this.pendingOffset < this.pendingFrames) return drained;
    }
    if (this.fillNextPendingChunk() <= 0) return 0;
    return this.drainPending();
  }

  private fillNextPendingChunk(): number {
    const freeFrames = this.producer.getFreeFrames();
    if (freeFrames <= 0) return 0;
    if (this.mutedForExtremeSpeed) {
      const silentFrames = Math.min(freeFrames, this.outL.length);
      this.outL.fill(0, 0, silentFrames);
      this.outR.fill(0, 0, silentFrames);
      this.pendingFrames = silentFrames;
      this.pendingOffset = 0;
      this.sourceReadFrame += Math.round(silentFrames * this.speedMultiplier);
      return silentFrames;
    }
    const pullCount = Math.min(
      DEFAULT_MAX_PULL_SOURCE_FRAMES,
      Math.max(
        2_048,
        Math.ceil(Math.min(freeFrames, this.outL.length) * this.speedMultiplier) + 2_048,
      ),
    );
    const signal = this.inFlightAbort?.signal;
    const mixParams =
      signal !== undefined
        ? { sourceStartFrame: this.sourceReadFrame, frameCount: pullCount, signal }
        : { sourceStartFrame: this.sourceReadFrame, frameCount: pullCount };
    const mixed = this.mixer.mixSourceWindow(mixParams);
    const res = this.stretcher.process(
      mixed.left,
      mixed.right,
      mixed.frameCount,
      this.outL,
      this.outR,
    );
    this.sourceReadFrame += res.consumedInputFrames;
    if (res.producedOutputFrames <= 0) return 0;
    this.pendingFrames = res.producedOutputFrames;
    this.pendingOffset = 0;
    return res.producedOutputFrames;
  }

  public dispose(): void {
    this.inFlightAbort?.abort();
    this.inFlightAbort = null;
    this.stretcher.reset();
  }

  private handleEpochTransition(
    newEpoch: number,
    seekOriginSourceFrame: number,
    seekOriginTimelineFrame?: number,
  ): void {
    this.inFlightAbort?.abort();
    this.inFlightAbort = new AbortController();
    this.stretcher.reset();
    this.pendingFrames = 0;
    this.pendingOffset = 0;
    this.sourceReadFrame = Math.max(0, Math.round(seekOriginSourceFrame));
    this.exactDeliveredSourceFrame = this.sourceReadFrame;
    const fallbackOut = Math.round(seekOriginSourceFrame / this.speedMultiplier);
    this.sabOutputFrame = Math.max(0, Math.round(seekOriginTimelineFrame ?? fallbackOut));
    this.lastProducerEpoch = newEpoch;
    // Publish PRODUCER_EPOCH immediately BEFORE fresh writes (T-016 deadlock-free handshake).
    this.producer.beginSeekEpoch(newEpoch);
  }

  private drainPending(): number {
    const chunk: StereoPcmChunk = {
      left: this.outL,
      right: this.outR,
      frameCount: this.pendingFrames,
      startFrame: this.sabOutputFrame,
      sampleRateHz: this.mixer.sampleRateHz,
    };
    const written = this.producer.writeChunk(chunk, this.pendingOffset);
    this.pendingOffset += written;
    this.sabOutputFrame += written;
    this.exactDeliveredSourceFrame += written * this.speedMultiplier;
    return written;
  }
}
