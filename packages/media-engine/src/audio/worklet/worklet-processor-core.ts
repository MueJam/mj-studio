import { SamplePeakPreviewLimiter } from "./sample-peak-limiter";
import {
  DEFAULT_FALLBACK_ACK_INTERVAL_MS,
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_LIMITER_RELEASE_MS,
  type IAudioSabConsumerPort,
  type IMessagePortLike,
  isPowerOfTwo,
  type MainToWorkletMessage,
  PlaybackState,
  q16ToLinear,
  TRANSITION_FADE_FRAMES,
  type WorkletToMainMessage,
} from "./types";

/** Construction parameters shared between browser `AudioWorkletProcessor` and Node tests. */
export interface AudioProcessorCoreOptions {
  readonly mode: "sab-ring" | "message-port-chunks";
  readonly sampleRateHz: number;
  readonly capacityFrames: number;
  readonly consumer?: IAudioSabConsumerPort;
  readonly port?: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage>;
  readonly ackIntervalMs?: number;
  readonly limiterReleaseMs?: number;
}

function validateCoreOptions(options: AudioProcessorCoreOptions): number {
  const { sampleRateHz, capacityFrames, mode, consumer } = options;
  if (!Number.isFinite(sampleRateHz) || !Number.isInteger(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be a positive integer, got ${sampleRateHz}.`);
  }
  if (!isPowerOfTwo(capacityFrames)) {
    throw new RangeError(`capacityFrames must be a power of 2, got ${capacityFrames}.`);
  }
  if (mode === "sab-ring" && !consumer) {
    throw new Error("sab-ring mode requires an IAudioSabConsumerPort consumer.");
  }
  const ackIntervalMs = options.ackIntervalMs ?? DEFAULT_FALLBACK_ACK_INTERVAL_MS;
  if (!Number.isFinite(ackIntervalMs) || ackIntervalMs <= 0) {
    throw new RangeError(`ackIntervalMs must be a positive finite number, got ${ackIntervalMs}.`);
  }
  return Math.max(1, Math.round((ackIntervalMs / 1000) * sampleRateHz));
}

/**
 * Pure real-time audio processor core shared by `AudioWorkletProcessor` and Node/Vitest.
 *
 * Allocates fallback circular `Float32Array` buffers ONLY in `"message-port-chunks"` mode
 * (saving 2 MiB in `"sab-ring"` mode). Performs zero heap allocations inside `process()`
 * and zero `port.postMessage()` calls in `"sab-ring"` mode.
 */
export class MuejamAudioProcessorCore {
  private readonly mode: "sab-ring" | "message-port-chunks";
  private readonly capacityFrames: number;
  private readonly capacityMask: number;
  private readonly consumer: IAudioSabConsumerPort | null;
  private readonly port: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage> | null;
  private readonly limiter: SamplePeakPreviewLimiter;
  private readonly fallbackLeft: Float32Array | null;
  private readonly fallbackRight: Float32Array | null;
  private readonly ackIntervalFrames: number;

  private playheadFrame = 0;
  private currentEpoch = 0;
  private hasRenderedInEpoch = false;
  private underrunCount = 0;

  private fallbackWriteIndex = 0;
  private fallbackReadIndex = 0;
  private fallbackPlaybackState: PlaybackState = PlaybackState.Stopped;
  private fallbackGainLinear = 1;
  private fallbackCeilingLinear: number = DEFAULT_LIMITER_CEILING_LINEAR;
  private framesSinceLastAck = 0;

  private lastSampleLeft = 0;
  private lastSampleRight = 0;
  private fadeRemainingFrames = 0;
  private fadeStartLeft = 0;
  private fadeStartRight = 0;
  private wasPlaying = false;

  constructor(options: AudioProcessorCoreOptions) {
    this.ackIntervalFrames = validateCoreOptions(options);
    this.mode = options.mode;
    this.capacityFrames = options.capacityFrames;
    this.consumer = options.consumer ?? null;
    this.port = options.port ?? null;
    this.limiter = new SamplePeakPreviewLimiter(
      options.sampleRateHz,
      options.limiterReleaseMs ?? DEFAULT_LIMITER_RELEASE_MS,
    );

    if (options.mode === "message-port-chunks") {
      this.fallbackLeft = new Float32Array(options.capacityFrames);
      this.fallbackRight = new Float32Array(options.capacityFrames);
      this.capacityMask = options.capacityFrames - 1;
      if (this.port) {
        this.port.onmessage = (event) => {
          this.handleMessage(event.data);
        };
      }
    } else {
      this.fallbackLeft = null;
      this.fallbackRight = null;
      this.capacityMask = 0;
    }
  }

  /** Total bytes allocated for internal fallback PCM buffers (`0` in `"sab-ring"` mode). */
  public get fallbackBufferBytes(): number {
    return (this.fallbackLeft?.byteLength ?? 0) + (this.fallbackRight?.byteLength ?? 0);
  }

  /** Handle an incoming control or PCM chunk message in `"message-port-chunks"` mode. */
  public handleMessage(message: MainToWorkletMessage): void {
    if (this.mode !== "message-port-chunks") return;
    if (message.type === "pcm-chunk") {
      this.handlePcmChunk(message);
    } else if (message.type === "seek") {
      this.handleFallbackSeek(message.epoch, message.originFrame);
    } else if (message.type === "playback-state") {
      this.fallbackPlaybackState = message.state;
    } else if (message.type === "gain") {
      this.fallbackGainLinear = q16ToLinear(message.gainQ16);
      this.fallbackCeilingLinear = q16ToLinear(message.ceilingQ16);
    }
  }

  /** Render one Web Audio quantum of arbitrary length. Always returns `true`. */
  public process(outputs: ReadonlyArray<ReadonlyArray<Float32Array>>): true {
    const outputBus = outputs[0];
    const outLeft = outputBus?.[0];
    if (!outputBus || !outLeft || outLeft.length === 0) return true;
    const outRight = outputBus.length >= 2 ? (outputBus[1] ?? null) : null;
    if (this.mode === "sab-ring") {
      this.processSabQuantum(outLeft, outRight, outLeft.length);
    } else {
      this.processFallbackQuantum(outLeft, outRight, outLeft.length);
    }
    return true;
  }

  private processSabQuantum(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    frameCount: number,
  ): void {
    const consumer = this.consumer;
    if (consumer === null) {
      this.writeSilenceWithFade(outLeft, outRight, 0, frameCount);
      return;
    }
    if (!this.tryCompleteSabSeekHandshake(consumer)) {
      this.armFadeOutIfNeeded();
      this.writeSilenceWithFade(outLeft, outRight, 0, frameCount);
      return;
    }
    if (consumer.getPlaybackState() !== PlaybackState.Playing) {
      this.transitionToPausedOrStopped(outLeft, outRight, frameCount);
      return;
    }

    this.wasPlaying = true;
    const toRead = Math.min(consumer.getAvailableFrames(), frameCount);
    const framesConsumed = toRead > 0 ? consumer.readIntoStereo(outLeft, outRight, 0, toRead) : 0;
    this.applyLimiterInPlace(
      outLeft,
      outRight,
      framesConsumed,
      consumer.getGainLinear(),
      consumer.getCeilingLinear(),
    );
    this.finalizeQuantumTail(outLeft, outRight, framesConsumed, frameCount, consumer);
  }

  /**
   * Returns `true` when already synced to `targetEpoch` and safe to render audio.
   * Returns `false` while seeking or on the handshake quantum so transitions fade cleanly.
   */
  private tryCompleteSabSeekHandshake(consumer: IAudioSabConsumerPort): boolean {
    const targetEpoch = consumer.getTargetEpoch();
    if (targetEpoch === this.currentEpoch) {
      return true;
    }
    if (consumer.getProducerEpoch() !== targetEpoch) {
      return false;
    }
    const epochWriteStart = consumer.getEpochWriteStart();
    consumer.snapReadIndex(epochWriteStart);
    const originFrame = consumer.readOriginFrame();
    consumer.publishPlayheadFrame(originFrame);
    this.playheadFrame = originFrame;
    this.hasRenderedInEpoch = false;
    this.limiter.reset();

    // Re-check targetEpoch immediately before publishing consumerEpoch so a
    // simultaneous double-seek never publishes a mismatched epoch/origin pair.
    if (consumer.getTargetEpoch() !== targetEpoch) {
      return false;
    }
    consumer.publishConsumerEpoch(targetEpoch);
    this.currentEpoch = targetEpoch;
    return false;
  }

  private processFallbackQuantum(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    frameCount: number,
  ): void {
    const fbLeft = this.fallbackLeft;
    const fbRight = this.fallbackRight;
    if (fbLeft === null || fbRight === null) {
      this.writeSilenceWithFade(outLeft, outRight, 0, frameCount);
      return;
    }

    if (this.fallbackPlaybackState !== PlaybackState.Playing) {
      this.transitionToPausedOrStopped(outLeft, outRight, frameCount);
      this.maybeEmitFallbackAck(frameCount);
      return;
    }

    this.wasPlaying = true;
    const availableFrames = (this.fallbackWriteIndex - this.fallbackReadIndex) >>> 0;
    const framesConsumed = Math.min(availableFrames, frameCount);
    this.renderFallbackFrames(fbLeft, fbRight, outLeft, outRight, framesConsumed);
    if (framesConsumed > 0) {
      this.fallbackReadIndex = (this.fallbackReadIndex + framesConsumed) >>> 0;
    }
    this.finalizeQuantumTail(outLeft, outRight, framesConsumed, frameCount, null);
    this.maybeEmitFallbackAck(frameCount);
  }

  private finalizeQuantumTail(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    framesConsumed: number,
    frameCount: number,
    consumer: IAudioSabConsumerPort | null,
  ): void {
    if (framesConsumed > 0) {
      this.hasRenderedInEpoch = true;
      this.fadeRemainingFrames = 0;
      this.playheadFrame += framesConsumed;
      if (consumer !== null) consumer.publishPlayheadFrame(this.playheadFrame);
    }
    if (framesConsumed < frameCount) {
      if (this.hasRenderedInEpoch) {
        if (consumer !== null) consumer.incrementUnderrunCount();
        else this.underrunCount += 1;
      }
      this.armFadeOutIfNeeded();
      this.writeSilenceWithFade(outLeft, outRight, framesConsumed, frameCount);
    }
  }

  private renderFallbackFrames(
    fbLeft: Float32Array,
    fbRight: Float32Array,
    outLeft: Float32Array,
    outRight: Float32Array | null,
    framesConsumed: number,
  ): void {
    for (let i = 0; i < framesConsumed; i++) {
      const idx = (this.fallbackReadIndex + i) & this.capacityMask;
      const rawLeft = fbLeft[idx] ?? 0;
      const rawRight = fbRight[idx] ?? 0;
      const inLeft = outRight !== null ? rawLeft : 0.5 * (rawLeft + rawRight);
      const inRight = outRight !== null ? rawRight : inLeft;
      this.limiter.applyStereoFrame(
        inLeft,
        inRight,
        this.fallbackGainLinear,
        this.fallbackCeilingLinear,
      );
      const limitedLeft = this.limiter.outLeft;
      const limitedRight = this.limiter.outRight;
      outLeft[i] = limitedLeft;
      if (outRight !== null) {
        outRight[i] = limitedRight;
      }
      this.lastSampleLeft = limitedLeft;
      this.lastSampleRight = limitedRight;
    }
  }

  private handlePcmChunk(
    message: Extract<MainToWorkletMessage, { readonly type: "pcm-chunk" }>,
  ): void {
    const fbLeft = this.fallbackLeft;
    const fbRight = this.fallbackRight;
    if (fbLeft === null || fbRight === null || message.epoch < this.currentEpoch) {
      return;
    }
    if (message.epoch > this.currentEpoch) {
      this.handleFallbackSeek(message.epoch, message.startFrame);
    }
    const freeFrames = this.getFallbackFreeFrames();
    const boundedCount = Math.min(
      Math.max(0, message.frameCount),
      freeFrames,
      message.left.length,
      message.right.length,
    );
    if (boundedCount === 0) {
      return;
    }
    const writePos = this.fallbackWriteIndex & this.capacityMask;
    const firstPart = Math.min(boundedCount, this.capacityFrames - writePos);
    const secondPart = boundedCount - firstPart;
    fbLeft.set(message.left.subarray(0, firstPart), writePos);
    fbRight.set(message.right.subarray(0, firstPart), writePos);
    if (secondPart > 0) {
      fbLeft.set(message.left.subarray(firstPart, boundedCount), 0);
      fbRight.set(message.right.subarray(firstPart, boundedCount), 0);
    }
    this.fallbackWriteIndex = (this.fallbackWriteIndex + boundedCount) >>> 0;
  }

  private handleFallbackSeek(epoch: number, originFrame: number): void {
    this.fallbackReadIndex = 0;
    this.fallbackWriteIndex = 0;
    this.currentEpoch = epoch;
    this.playheadFrame = originFrame;
    this.hasRenderedInEpoch = false;
    this.limiter.reset();
    this.lastSampleLeft = 0;
    this.lastSampleRight = 0;
    this.fadeRemainingFrames = 0;
  }

  private getFallbackFreeFrames(): number {
    const availableFrames = (this.fallbackWriteIndex - this.fallbackReadIndex) >>> 0;
    return this.capacityFrames - availableFrames;
  }

  private maybeEmitFallbackAck(frameCount: number): void {
    if (this.port === null) {
      return;
    }
    this.framesSinceLastAck += frameCount;
    if (this.framesSinceLastAck < this.ackIntervalFrames) {
      return;
    }
    this.framesSinceLastAck =
      this.framesSinceLastAck >= this.ackIntervalFrames * 2
        ? 0
        : this.framesSinceLastAck - this.ackIntervalFrames;
    this.port.postMessage({
      type: "clock-ack",
      epoch: this.currentEpoch,
      playheadFrame: this.playheadFrame,
      freeFrames: this.getFallbackFreeFrames(),
      underrunCount: this.underrunCount,
    });
  }

  private applyLimiterInPlace(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    framesConsumed: number,
    gainLinear: number,
    ceilingLinear: number,
  ): void {
    for (let i = 0; i < framesConsumed; i++) {
      const rawLeft = outLeft[i] ?? 0;
      const rawRight = outRight !== null ? (outRight[i] ?? 0) : rawLeft;
      this.limiter.applyStereoFrame(rawLeft, rawRight, gainLinear, ceilingLinear);
      const limitedLeft = this.limiter.outLeft;
      const limitedRight = this.limiter.outRight;
      outLeft[i] = limitedLeft;
      if (outRight !== null) {
        outRight[i] = limitedRight;
      }
      this.lastSampleLeft = limitedLeft;
      this.lastSampleRight = limitedRight;
    }
  }

  private transitionToPausedOrStopped(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    frameCount: number,
  ): void {
    if (this.wasPlaying) {
      this.armFadeOutIfNeeded();
      this.wasPlaying = false;
    }
    this.writeSilenceWithFade(outLeft, outRight, 0, frameCount);
  }

  private armFadeOutIfNeeded(): void {
    if (this.fadeRemainingFrames > 0 || (this.lastSampleLeft === 0 && this.lastSampleRight === 0)) {
      return;
    }
    this.fadeStartLeft = this.lastSampleLeft;
    this.fadeStartRight = this.lastSampleRight;
    this.fadeRemainingFrames = TRANSITION_FADE_FRAMES;
  }

  private writeSilenceWithFade(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    startOffset: number,
    endOffset: number,
  ): void {
    for (let i = startOffset; i < endOffset; i++) {
      let sampleLeft = 0;
      let sampleRight = 0;
      if (this.fadeRemainingFrames > 0) {
        const factor = (this.fadeRemainingFrames - 1) / TRANSITION_FADE_FRAMES;
        sampleLeft = this.fadeStartLeft * factor;
        sampleRight = this.fadeStartRight * factor;
        this.fadeRemainingFrames -= 1;
        this.lastSampleLeft = sampleLeft;
        this.lastSampleRight = sampleRight;
      }
      outLeft[i] = sampleLeft;
      if (outRight !== null) {
        outRight[i] = sampleRight;
      }
    }
  }
}
