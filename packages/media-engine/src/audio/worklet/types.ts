import type { AudioTransportMode, PlayheadClockMode } from "../../capabilities/types";
import { FLICKS_PER_SECOND } from "../../ingest/pts-index";

export { DEFAULT_SAMPLE_RATE_HZ, type StereoPcmChunk } from "../dsp/types";

/** 2 cache lines (`32 x Int32 = 128 bytes`) isolating real-time Consumer writes on CL1. */
export const CONTROL_WORD_COUNT = 32;
export const CONTROL_BYTES = CONTROL_WORD_COUNT * 4;

/** Default ring capacity in frames (power of 2: `5.46 s` @ `48 kHz` = `2.0 MiB` stereo PCM). */
export const DEFAULT_RING_CAPACITY_FRAMES = 262_144;

/** Standard Web Audio render quantum size in frames (variable quanta supported at runtime). */
export const DEFAULT_AUDIO_QUANTUM_FRAMES = 128;

/** Bounded retry count for lock-free seqlock reads (no unbounded spin loops). */
export const MAX_SEQLOCK_RETRIES = 8;

/** Linear sample-peak ceiling default (`-1.0 dBFS`). */
export const DEFAULT_LIMITER_CEILING_LINEAR = 10 ** (-1 / 20);

/** Default preview limiter 1-pole smooth release time constant in milliseconds. */
export const DEFAULT_LIMITER_RELEASE_MS = 80;

/** Zero-alloc linear fade-out length on underrun, pause/stop, or seek transition. */
export const TRANSITION_FADE_FRAMES = 16;

/** Q16 fixed-point unit scale (`65_536 = 1.0`). */
export const Q16_ONE = 65_536;

/** Default fallback ack interval in milliseconds for `"message-port-chunks"` mode. */
export const DEFAULT_FALLBACK_ACK_INTERVAL_MS = 40;

/** Maximum forward `performance.now()` extrapolation cap in `"raf-interpolated"` mode. */
export const MAX_INTERPOLATION_DRIFT_MS = 250;

/** Maximum valid `getOutputTimestamp()` latency delta before falling back to context latencies. */
export const MAX_VALID_LATENCY_SEC = 2.0;

/** Exact `2^32` constant for zero-`BigInt` non-negative `int53` hi/lo split & join. */
export const TWO_POW_32 = 4_294_967_296;

const FLICKS_PER_SECOND_BIGINT = BigInt(FLICKS_PER_SECOND);

/** Registered name for the browser `AudioWorkletProcessor`. */
export const MUEJAM_AUDIO_WORKLET_NAME = "muejam-audio-worklet";

/** Playback transport state stored atomically in `SabControlWord.PLAYBACK_STATE`. */
export const PlaybackState = {
  Stopped: 0,
  Playing: 1,
  Paused: 2,
} as const;
export type PlaybackState = (typeof PlaybackState)[keyof typeof PlaybackState];

/**
 * Strictly single-writer 32-word (`128`-byte) SAB control header.
 *
 * - CL0 (`0..2`): Producer (Media Worker) sole writer.
 * - CL0 (`8..15`): Main Thread (`MainThreadAudioController`) sole writer.
 * - CL1 (`16..21`): Consumer (`AudioWorklet`) sole writer — isolated cache line.
 */
export const SabControlWord = {
  WRITE_INDEX: 0,
  PRODUCER_EPOCH: 1,
  EPOCH_WRITE_START: 2,
  ORIGIN_LO: 8,
  ORIGIN_HI: 9,
  ORIGIN_SEQ: 10,
  EPOCH: 11,
  PLAYBACK_STATE: 12,
  LATENCY_FRAMES: 13,
  GAIN_Q16: 14,
  CEILING_Q16: 15,
  READ_INDEX: 16,
  PLAYHEAD_LO: 17,
  PLAYHEAD_HI: 18,
  PLAYHEAD_SEQ: 19,
  UNDERRUN_COUNT: 20,
  CONSUMER_EPOCH: 21,
} as const;
export type SabControlWord = (typeof SabControlWord)[keyof typeof SabControlWord];

/** Immutable geometry shared between Main Thread, Media Worker, and `AudioWorklet`. */
export interface AudioRingConfig {
  readonly sampleRateHz: number;
  readonly capacityFrames: number;
}

/** Immutable options passed once via `AudioWorkletNode` `processorOptions`. */
export interface WorkletProcessorOptions {
  readonly mode: Extract<AudioTransportMode, "sab-ring" | "message-port-chunks">;
  readonly sampleRateHz: number;
  readonly capacityFrames: number;
  readonly sab?: SharedArrayBuffer;
  readonly ackIntervalMs?: number;
  readonly limiterReleaseMs?: number;
}

/** Zero-React-render playhead clock snapshot read by UI or Media Worker (`REQ-MED-02`). */
export interface ClockSnapshot {
  readonly rawPlayheadFrame: number;
  readonly originFrame: number;
  readonly latencyFrames: number;
  readonly compensatedFrame: number;
  readonly compensatedFlicks: number;
  readonly epoch: number;
  readonly synced: boolean;
  readonly playbackState: PlaybackState;
  readonly underrunCount: number;
  readonly sampleRateHz: number;
}

/** Messages exchanged over `AudioWorkletNode.port` in fallback / control paths. */
export type MainToWorkletMessage =
  | {
      readonly type: "pcm-chunk";
      readonly epoch: number;
      readonly startFrame: number;
      readonly frameCount: number;
      readonly left: Float32Array;
      readonly right: Float32Array;
    }
  | {
      readonly type: "seek";
      readonly epoch: number;
      readonly originFrame: number;
    }
  | {
      readonly type: "playback-state";
      readonly state: PlaybackState;
    }
  | {
      readonly type: "gain";
      readonly gainQ16: number;
      readonly ceilingQ16: number;
    };

export type WorkletToMainMessage = {
  readonly type: "clock-ack";
  readonly epoch: number;
  readonly playheadFrame: number;
  readonly freeFrames: number;
  readonly underrunCount: number;
};

/** Narrow structural subset of `MessagePort` for Node/Vitest compatibility. */
export interface IMessagePortLike<TIn = unknown, TOut = unknown> {
  onmessage: ((event: { readonly data: TIn }) => void) | null;
  postMessage(message: TOut, transfer?: Transferable[]): void;
}

/** Narrow read-only clock interface consumed by UI / Media Worker (`T-017`). */
export interface IAudioClockReader {
  readonly clockMode: PlayheadClockMode;
  readonly sampleRateHz: number;
  getClockSnapshot(): ClockSnapshot;
  getPlayheadFlicks(): number;
}

/** Narrow Consumer port consumed by `MuejamAudioProcessorCore` (zero cross-worker deps). */
export interface IAudioSabConsumerPort {
  readonly capacityFrames: number;
  readonly sampleRateHz: number;
  getTargetEpoch(): number;
  getProducerEpoch(): number;
  getEpochWriteStart(): number;
  getPlaybackState(): PlaybackState;
  getGainLinear(): number;
  getCeilingLinear(): number;
  readOriginFrame(): number;
  getAvailableFrames(): number;
  readIntoStereo(
    outLeft: Float32Array,
    outRight: Float32Array | null,
    outOffset: number,
    maxFrames: number,
  ): number;
  snapReadIndex(newReadIndex: number): void;
  publishPlayheadFrame(playheadFrame: number): void;
  incrementUnderrunCount(): void;
  publishConsumerEpoch(epoch: number): void;
}

/** Narrow Main-Thread control port written by `MainThreadAudioController`. */
export interface IAudioSabControlPort {
  readonly capacityFrames: number;
  readonly sampleRateHz: number;
  getEpoch(): number;
  setOriginAndBumpEpoch(originFrame: number): number;
  setPlaybackState(state: PlaybackState): void;
  setLatencyFrames(latencyFrames: number): void;
  setGainAndCeilingQ16(gainQ16: number, ceilingQ16: number): void;
  readClockSnapshot(): ClockSnapshot;
}

/** Structural subset of `AudioTimestamp` returned by `AudioContext.getOutputTimestamp()`. */
export interface AudioOutputTimestampLike {
  readonly contextTime?: number;
  readonly performanceTime?: number;
}

/** Narrow structural subset of `AudioContext` for deterministic controller testing. */
export interface IAudioContextPort {
  readonly state: "suspended" | "running" | "closed" | "interrupted";
  readonly sampleRate: number;
  readonly currentTime: number;
  readonly baseLatency?: number;
  readonly outputLatency?: number;
  readonly destination: unknown;
  readonly audioWorklet?: {
    addModule(moduleUrl: string): Promise<void>;
  };
  getOutputTimestamp?(): AudioOutputTimestampLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
}

/** Narrow structural subset of `AudioWorkletNode`. */
export interface IAudioWorkletNodePort {
  readonly port: IMessagePortLike<WorkletToMainMessage, MainToWorkletMessage>;
  connect(destination: unknown): void;
  disconnect(): void;
}

export interface AudioWorkletNodeCreateOptions {
  readonly numberOfInputs: number;
  readonly numberOfOutputs: number;
  readonly outputChannelCount: number[];
  readonly processorOptions: WorkletProcessorOptions;
}

/** Dependency-inverted host environment for `MainThreadAudioController`. */
export interface IAudioWorkletHostEnv {
  readonly isMainThread: boolean;
  nowMs(): number;
  createAudioContext(requestedSampleRateHz: number): IAudioContextPort;
  createWorkletNode(
    context: IAudioContextPort,
    processorName: string,
    options: AudioWorkletNodeCreateOptions,
  ): IAudioWorkletNodePort;
  createSab?(config: AudioRingConfig): SharedArrayBuffer;
  attachSabControl?(sab: SharedArrayBuffer, config: AudioRingConfig): IAudioSabControlPort;
}

/** Guard safe against `!crossOriginIsolated` browsers where `SharedArrayBuffer` is omitted. */
export function hasSharedArrayBufferSupport(): boolean {
  return typeof SharedArrayBuffer !== "undefined";
}

/** True iff `value` is a strictly positive power of 2 integer fitting `u32`. */
export function isPowerOfTwo(value: number): boolean {
  return (
    Number.isInteger(value) && value > 0 && value <= 0x8000_0000 && (value & (value - 1)) === 0
  );
}

/** Clamp a linear floating-point gain/ceiling to Q16 fixed-point integer `[0, 0x7FFF_FFFF]`. */
export function linearToQ16(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0) return 0;
  const scaled = Math.round(linear * Q16_ONE);
  return Math.min(scaled, 0x7fff_ffff);
}

/** Convert a Q16 fixed-point integer back to linear floating-point scale. */
export function q16ToLinear(q16: number): number {
  return q16 <= 0 ? 0 : q16 / Q16_ONE;
}

/**
 * Exact non-overflow conversion from audio frame index to `int53` Flicks.
 * Divides first when `FLICKS_PER_SECOND % sampleRateHz === 0` (`48 kHz -> 14_700`,
 * `44.1 kHz -> 16_000`), using `BigInt` rounding otherwise.
 */
export function framesToFlicks(frames: number, sampleRateHz: number): number {
  if (!Number.isFinite(frames) || !Number.isInteger(frames) || frames < 0) {
    throw new RangeError(`frames must be a non-negative integer, got ${frames}.`);
  }
  if (!Number.isFinite(sampleRateHz) || !Number.isInteger(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError(`sampleRateHz must be a positive integer, got ${sampleRateHz}.`);
  }
  let result: number;
  if (FLICKS_PER_SECOND % sampleRateHz === 0) {
    const flicksPerFrame = FLICKS_PER_SECOND / sampleRateHz;
    result = frames * flicksPerFrame;
  } else {
    const rateBig = BigInt(sampleRateHz);
    const rounded = (BigInt(frames) * FLICKS_PER_SECOND_BIGINT + rateBig / 2n) / rateBig;
    if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new RangeError(`framesToFlicks overflowed int53 for frames=${frames}.`);
    }
    result = Number(rounded);
  }
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`framesToFlicks overflowed int53 for frames=${frames}.`);
  }
  return result;
}
