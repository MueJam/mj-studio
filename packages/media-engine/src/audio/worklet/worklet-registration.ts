import { attachAudioSabConsumer } from "./sab-ring";
import {
  type IMessagePortLike,
  type MainToWorkletMessage,
  MUEJAM_AUDIO_WORKLET_NAME,
  type WorkletProcessorOptions,
  type WorkletToMainMessage,
} from "./types";
import { MuejamAudioProcessorCore } from "./worklet-processor-core";

interface AudioWorkletProcessorBase {
  readonly port: IMessagePortLike<MainToWorkletMessage, WorkletToMainMessage>;
  process(
    inputs: ReadonlyArray<ReadonlyArray<Float32Array>>,
    outputs: ReadonlyArray<ReadonlyArray<Float32Array>>,
  ): boolean;
}

interface AudioWorkletProcessorConstructor {
  new (options?: {
    readonly processorOptions?: WorkletProcessorOptions;
  }): AudioWorkletProcessorBase;
}

type RegisterProcessorFn = (name: string, ctor: AudioWorkletProcessorConstructor) => void;

export interface AudioWorkletScopeLike {
  readonly AudioWorkletProcessor?: AudioWorkletProcessorConstructor;
  readonly registerProcessor?: RegisterProcessorFn;
}

function resolveProcessorOptions(options?: {
  readonly processorOptions?: WorkletProcessorOptions;
}): WorkletProcessorOptions {
  const proc = options?.processorOptions;
  if (!proc) {
    throw new Error("MuejamAudioWorkletProcessor requires processorOptions.");
  }
  return proc;
}

/**
 * Pure `AudioWorkletProcessor` wrapper constructor (zero DOM / `mediabunny` / controller deps).
 * Reads immutable config from `options.processorOptions` rather than module globals.
 */
export function createMuejamAudioWorkletProcessorClass(
  BaseProcessor: AudioWorkletProcessorConstructor,
): AudioWorkletProcessorConstructor {
  return class MuejamAudioWorkletProcessor extends BaseProcessor {
    private readonly core: MuejamAudioProcessorCore;

    public constructor(options?: { readonly processorOptions?: WorkletProcessorOptions }) {
      super(options);
      const proc = resolveProcessorOptions(options);
      const consumer =
        proc.mode === "sab-ring" && proc.sab !== undefined
          ? attachAudioSabConsumer(proc.sab, {
              sampleRateHz: proc.sampleRateHz,
              capacityFrames: proc.capacityFrames,
            })
          : undefined;
      this.core = new MuejamAudioProcessorCore({
        mode: proc.mode,
        sampleRateHz: proc.sampleRateHz,
        capacityFrames: proc.capacityFrames,
        consumer,
        port: proc.mode === "message-port-chunks" ? this.port : undefined,
        ackIntervalMs: proc.ackIntervalMs,
        limiterReleaseMs: proc.limiterReleaseMs,
      });
    }

    public override process(
      _inputs: ReadonlyArray<ReadonlyArray<Float32Array>>,
      outputs: ReadonlyArray<ReadonlyArray<Float32Array>>,
    ): boolean {
      return this.core.process(outputs);
    }
  };
}

/**
 * Registers `MUEJAM_AUDIO_WORKLET_NAME` in the active `AudioWorkletGlobalScope`.
 * Safe no-op return `false` when called outside an `AudioWorkletGlobalScope`.
 */
export function registerMuejamAudioWorklet(
  scope: AudioWorkletScopeLike = globalThis as unknown as AudioWorkletScopeLike,
): boolean {
  const BaseProcessor = scope.AudioWorkletProcessor;
  const registerFn = scope.registerProcessor;
  if (typeof BaseProcessor !== "function" || typeof registerFn !== "function") {
    return false;
  }
  registerFn(MUEJAM_AUDIO_WORKLET_NAME, createMuejamAudioWorkletProcessorClass(BaseProcessor));
  return true;
}

// Auto-register when executed directly as an AudioWorklet module script.
registerMuejamAudioWorklet();
