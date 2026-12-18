import { InterpolatedClockReader, MessagePortAudioProducer } from "./message-port-bridge";
import {
  type AudioRingConfig,
  type ClockSnapshot,
  DEFAULT_FALLBACK_ACK_INTERVAL_MS,
  DEFAULT_LIMITER_CEILING_LINEAR,
  DEFAULT_LIMITER_RELEASE_MS,
  DEFAULT_RING_CAPACITY_FRAMES,
  DEFAULT_SAMPLE_RATE_HZ,
  framesToFlicks,
  hasSharedArrayBufferSupport,
  type IAudioClockReader,
  type IAudioContextPort,
  type IAudioSabControlPort,
  type IAudioWorkletHostEnv,
  type IAudioWorkletNodePort,
  isPowerOfTwo,
  linearToQ16,
  MAX_VALID_LATENCY_SEC,
  MUEJAM_AUDIO_WORKLET_NAME,
  PlaybackState,
  type WorkletProcessorOptions,
  type WorkletToMainMessage,
} from "./types";

type AudioTransportMode = WorkletProcessorOptions["mode"] | "audio-unavailable";
type PlayheadClockMode = IAudioClockReader["clockMode"];

export interface AudioEngineControllerOptions {
  readonly env: IAudioWorkletHostEnv;
  readonly audioTransport: AudioTransportMode;
  readonly requestedSampleRateHz?: number;
  readonly capacityFrames?: number;
  readonly workletModuleUrl?: string;
  readonly ackIntervalMs?: number;
  readonly limiterReleaseMs?: number;
  readonly initialGainLinear?: number;
  readonly initialCeilingLinear?: number;
}

function readFallbackLatencySec(context: IAudioContextPort): number {
  const baseSec =
    context.baseLatency !== undefined && Number.isFinite(context.baseLatency)
      ? context.baseLatency
      : 0;
  const outputSec =
    context.outputLatency !== undefined && Number.isFinite(context.outputLatency)
      ? context.outputLatency
      : 0;
  return Math.max(0, baseSec + outputSec);
}

function resolveMeasuredLatencySec(context: IAudioContextPort, nowMs: number): number {
  const fallbackSec = readFallbackLatencySec(context);
  if (context.state !== "running") return fallbackSec;
  const ts = context.getOutputTimestamp?.();
  if (
    ts === undefined ||
    ts.contextTime === undefined ||
    ts.performanceTime === undefined ||
    !Number.isFinite(ts.contextTime) ||
    !Number.isFinite(ts.performanceTime) ||
    !Number.isFinite(context.currentTime) ||
    !Number.isFinite(nowMs) ||
    ts.contextTime <= 0 ||
    ts.performanceTime <= 0
  ) {
    return fallbackSec;
  }
  const latencySec = context.currentTime - (ts.contextTime + (nowMs - ts.performanceTime) / 1000);
  if (!Number.isFinite(latencySec) || latencySec < 0 || latencySec > MAX_VALID_LATENCY_SEC) {
    return fallbackSec;
  }
  return latencySec;
}

/**
 * Computes hardware-compensated audio output latency in frames.
 * Uses `getOutputTimestamp()` only when `context.state === "running"`, both
 * timestamp fields are strictly positive & finite, and the resulting delta sits
 * inside `[0, MAX_VALID_LATENCY_SEC]`; otherwise falls back to `baseLatency + outputLatency`.
 */
export function computeCompensatedLatencyFrames(context: IAudioContextPort, nowMs: number): number {
  if (!Number.isFinite(context.sampleRate) || context.sampleRate <= 0) {
    return 0;
  }
  const latencySec = resolveMeasuredLatencySec(context, nowMs);
  return Math.max(0, Math.round(latencySec * context.sampleRate));
}

function resolveTransportMode(
  requested: AudioTransportMode,
  env: IAudioWorkletHostEnv,
): AudioTransportMode {
  if (
    requested === "sab-ring" &&
    (!hasSharedArrayBufferSupport() || !env.createSab || !env.attachSabControl)
  ) {
    return "message-port-chunks";
  }
  return requested;
}

/**
 * Main-thread-only audio engine lifecycle and clock coordinator.
 * Performs zero React hooks/state updates and zero per-quantum event emissions.
 */
export class MainThreadAudioController implements IAudioClockReader {
  private readonly env: IAudioWorkletHostEnv;
  private readonly requestedSampleRateHz: number;
  private readonly capacityFrames: number;
  private readonly workletModuleUrl: string | undefined;
  private readonly ackIntervalMs: number;
  private readonly limiterReleaseMs: number;
  private readonly transportMode: AudioTransportMode;

  private negotiatedSampleRateHz: number;
  private context: IAudioContextPort | null = null;
  private workletNode: IAudioWorkletNodePort | null = null;
  private sab: SharedArrayBuffer | null = null;
  private sabControl: IAudioSabControlPort | null = null;
  private portProducer: MessagePortAudioProducer | null = null;
  private interpolatedClock: InterpolatedClockReader | null = null;
  private epoch = 0;
  private originFrame = 0;
  private latencyFrames = 0;
  private gainQ16: number;
  private ceilingQ16: number;
  private playbackState: PlaybackState = PlaybackState.Stopped;
  private initialized = false;
  private disposed = false;

  constructor(options: AudioEngineControllerOptions) {
    if (!options.env.isMainThread) {
      throw new Error("MainThreadAudioController must be constructed on the main thread.");
    }
    const requestedRate = options.requestedSampleRateHz ?? DEFAULT_SAMPLE_RATE_HZ;
    if (!Number.isSafeInteger(requestedRate) || requestedRate <= 0) {
      throw new RangeError(
        `requestedSampleRateHz must be a positive integer, got ${requestedRate}.`,
      );
    }
    const capacityFrames = options.capacityFrames ?? DEFAULT_RING_CAPACITY_FRAMES;
    if (!isPowerOfTwo(capacityFrames)) {
      throw new RangeError(`capacityFrames must be a power of 2, got ${capacityFrames}.`);
    }
    this.env = options.env;
    this.requestedSampleRateHz = requestedRate;
    this.negotiatedSampleRateHz = requestedRate;
    this.capacityFrames = capacityFrames;
    this.workletModuleUrl = options.workletModuleUrl;
    this.ackIntervalMs = options.ackIntervalMs ?? DEFAULT_FALLBACK_ACK_INTERVAL_MS;
    this.limiterReleaseMs = options.limiterReleaseMs ?? DEFAULT_LIMITER_RELEASE_MS;
    this.gainQ16 = linearToQ16(options.initialGainLinear ?? 1);
    this.ceilingQ16 = linearToQ16(options.initialCeilingLinear ?? DEFAULT_LIMITER_CEILING_LINEAR);
    this.transportMode = resolveTransportMode(options.audioTransport, options.env);
  }

  get clockMode(): PlayheadClockMode {
    return this.transportMode === "sab-ring" ? "sab-atomic" : "raf-interpolated";
  }

  get sampleRateHz(): number {
    return this.negotiatedSampleRateHz;
  }

  getTransportMode(): AudioTransportMode {
    return this.transportMode;
  }

  getSharedArrayBuffer(): SharedArrayBuffer | null {
    return this.sab;
  }

  getMessagePortProducer(): MessagePortAudioProducer | null {
    return this.portProducer;
  }

  async init(): Promise<void> {
    if (this.disposed) {
      throw new Error("Cannot initialize a disposed MainThreadAudioController.");
    }
    if (this.initialized || this.transportMode === "audio-unavailable") {
      this.initialized = true;
      return;
    }
    const context = this.env.createAudioContext(this.requestedSampleRateHz);
    this.context = context;
    const osRateHz = Math.round(context.sampleRate);
    if (!Number.isSafeInteger(osRateHz) || osRateHz <= 0) {
      throw new RangeError(
        `Negotiated AudioContext sampleRate must be positive, got ${context.sampleRate}.`,
      );
    }
    // Bind OS-negotiated sample rate BEFORE creating SAB, processorOptions, or clock reader.
    this.negotiatedSampleRateHz = osRateHz;
    if (this.workletModuleUrl !== undefined && context.audioWorklet) {
      await context.audioWorklet.addModule(this.workletModuleUrl);
    }
    const config: AudioRingConfig = {
      sampleRateHz: osRateHz,
      capacityFrames: this.capacityFrames,
    };
    const processorOptions = this.setupTransportState(config);
    const node = this.env.createWorkletNode(context, MUEJAM_AUDIO_WORKLET_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions,
    });
    this.workletNode = node;
    this.wireNodePort(node);
    node.connect(context.destination);
    this.pushGainToTransport();
    this.refreshLatency();
    this.initialized = true;
  }

  async play(): Promise<void> {
    this.assertNotDisposed();
    this.applyPlaybackState(PlaybackState.Playing);
    if (
      this.context &&
      (this.context.state === "suspended" || this.context.state === "interrupted")
    ) {
      await this.context.resume();
    }
    this.refreshLatency();
  }

  async pause(): Promise<void> {
    this.assertNotDisposed();
    this.applyPlaybackState(PlaybackState.Paused);
    if (this.context && this.context.state === "running") {
      await this.context.suspend();
    }
  }

  async stop(): Promise<void> {
    this.assertNotDisposed();
    this.applyPlaybackState(PlaybackState.Stopped);
    if (this.context && this.context.state === "running") {
      await this.context.suspend();
    }
  }

  seekToFrame(timelineFrame: number): number {
    this.assertNotDisposed();
    if (!Number.isSafeInteger(timelineFrame) || timelineFrame < 0) {
      throw new RangeError(
        `timelineFrame must be a non-negative safe integer, got ${timelineFrame}.`,
      );
    }
    this.originFrame = timelineFrame;
    if (this.sabControl) {
      this.epoch = this.sabControl.setOriginAndBumpEpoch(timelineFrame);
    } else {
      this.epoch += 1;
      this.interpolatedClock?.setSeekTarget(this.epoch, timelineFrame);
      this.portProducer?.sendSeek(this.epoch, timelineFrame);
    }
    return this.epoch;
  }

  setGain(linear: number): void {
    this.assertNotDisposed();
    this.gainQ16 = linearToQ16(linear);
    this.pushGainToTransport();
  }

  setLimiterCeiling(linear: number): void {
    this.assertNotDisposed();
    this.ceilingQ16 = linearToQ16(linear);
    this.pushGainToTransport();
  }

  refreshLatency(): number {
    if (!this.context) return 0;
    const frames = computeCompensatedLatencyFrames(this.context, this.env.nowMs());
    this.latencyFrames = frames;
    this.sabControl?.setLatencyFrames(frames);
    this.interpolatedClock?.setLatencyFrames(frames);
    return frames;
  }

  getClockSnapshot(): ClockSnapshot {
    if (this.sabControl) return this.sabControl.readClockSnapshot();
    if (this.interpolatedClock) return this.interpolatedClock.getClockSnapshot();
    return {
      rawPlayheadFrame: this.originFrame,
      originFrame: this.originFrame,
      latencyFrames: this.latencyFrames,
      compensatedFrame: this.originFrame,
      compensatedFlicks: framesToFlicks(this.originFrame, this.negotiatedSampleRateHz),
      epoch: this.epoch,
      synced: false,
      playbackState: this.playbackState,
      underrunCount: 0,
      sampleRateHz: this.negotiatedSampleRateHz,
    };
  }

  getPlayheadFlicks(): number {
    return this.getClockSnapshot().compensatedFlicks;
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.applyPlaybackState(PlaybackState.Stopped);
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    const ctx = this.context;
    this.context = null;
    if (ctx && ctx.state !== "closed") {
      await ctx.close();
    }
    this.sabControl = null;
    this.sab = null;
    this.portProducer = null;
    this.interpolatedClock = null;
  }

  private setupTransportState(config: AudioRingConfig): WorkletProcessorOptions {
    if (this.transportMode === "sab-ring" && this.env.createSab && this.env.attachSabControl) {
      const sab = this.env.createSab(config);
      this.sab = sab;
      this.sabControl = this.env.attachSabControl(sab, config);
      this.sabControl.setPlaybackState(this.playbackState);
      this.epoch =
        this.originFrame > 0
          ? this.sabControl.setOriginAndBumpEpoch(this.originFrame)
          : this.sabControl.getEpoch();
      return {
        mode: "sab-ring",
        sampleRateHz: config.sampleRateHz,
        capacityFrames: config.capacityFrames,
        sab,
        ackIntervalMs: this.ackIntervalMs,
        limiterReleaseMs: this.limiterReleaseMs,
      };
    }
    this.interpolatedClock = new InterpolatedClockReader({
      sampleRateHz: config.sampleRateHz,
      nowMs: () => this.env.nowMs(),
    });
    this.interpolatedClock.setSeekTarget(this.epoch, this.originFrame);
    this.interpolatedClock.setPlaybackState(this.playbackState);
    return {
      mode: "message-port-chunks",
      sampleRateHz: config.sampleRateHz,
      capacityFrames: config.capacityFrames,
      ackIntervalMs: this.ackIntervalMs,
      limiterReleaseMs: this.limiterReleaseMs,
    };
  }

  private wireNodePort(node: IAudioWorkletNodePort): void {
    if (this.transportMode !== "message-port-chunks") return;
    const producer = new MessagePortAudioProducer(node.port, this.epoch, this.capacityFrames);
    this.portProducer = producer;
    node.port.onmessage = (event: { readonly data: WorkletToMainMessage }) => {
      producer.handleWorkletMessage(event.data);
      this.interpolatedClock?.handleWorkletMessage(event.data);
    };
    producer.sendSeek(this.epoch, this.originFrame);
    producer.sendPlaybackState(this.playbackState);
  }

  private applyPlaybackState(state: PlaybackState): void {
    this.playbackState = state;
    this.sabControl?.setPlaybackState(state);
    this.interpolatedClock?.setPlaybackState(state);
    this.portProducer?.sendPlaybackState(state);
  }

  private pushGainToTransport(): void {
    this.sabControl?.setGainAndCeilingQ16(this.gainQ16, this.ceilingQ16);
    this.portProducer?.sendGain(this.gainQ16, this.ceilingQ16);
  }

  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error("MainThreadAudioController has been disposed.");
    }
  }
}
