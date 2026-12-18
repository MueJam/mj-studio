import { ALL_FORMATS, type AudioSample, AudioSampleSink, BlobSource, Input } from "mediabunny";
import {
  AudioDecodeError,
  type AudioSampleHandle,
  type DecodeAudioWindowParams,
  type IAudioDecoderBackend,
  type IOpenAudioTrackSink,
  SURROUND_DOWNMIX_GAIN,
} from "./types";

const MAX_BACKEND_SAMPLES = 1_000_000;

export function createAbortError(message = "Audio decode aborted"): Error {
  return typeof DOMException === "function"
    ? new DOMException(message, "AbortError")
    : Object.assign(new Error(message), { name: "AbortError" });
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error
    ? error.name === "AbortError"
    : typeof error === "object" && error !== null && "name" in error && error.name === "AbortError";
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw isAbortError(signal.reason) ? signal.reason : createAbortError();
  }
}

export function rethrowDecodeError(error: unknown, params: DecodeAudioWindowParams): never {
  if (params.signal?.aborted) {
    throw isAbortError(error) ? error : createAbortError();
  }
  if (isAbortError(error) || error instanceof AudioDecodeError) {
    throw error;
  }
  const message = error instanceof Error ? error.message : String(error);
  throw new AudioDecodeError(params.stemId, params.sourceStartFrame, message, error);
}

type PlaneMixTarget = readonly [Float32Array | null, Float32Array | null, number] | null;

const SURROUND_51_GAINS: readonly (readonly [0 | 1 | 2, number] | null)[] = [
  [0, 1],
  [1, 1],
  [2, SURROUND_DOWNMIX_GAIN],
  null,
  [0, SURROUND_DOWNMIX_GAIN],
  [1, SURROUND_DOWNMIX_GAIN],
];

function addScaledToChannels(
  planeScratch: Float32Array,
  frameCount: number,
  targetLeft: Float32Array | null,
  targetRight: Float32Array | null,
  gainLinear: number,
): void {
  for (let i = 0; i < frameCount; i += 1) {
    const scaled = (planeScratch[i] ?? 0) * gainLinear;
    if (targetLeft !== null) targetLeft[i] = (targetLeft[i] ?? 0) + scaled;
    if (targetRight !== null) targetRight[i] = (targetRight[i] ?? 0) + scaled;
  }
}

function resolvePlaneTarget(
  planeIndex: number,
  channelCount: number,
  left: Float32Array,
  right: Float32Array,
): PlaneMixTarget {
  if (channelCount <= 1) return [left, right, 1];
  if (channelCount >= 6) {
    const spec = SURROUND_51_GAINS[planeIndex];
    if (!spec) return null;
    const [route, gain] = spec;
    return [route === 1 ? null : left, route === 0 ? null : right, gain];
  }
  if (planeIndex === 0) return [left, null, 1];
  if (planeIndex === 1) return [null, right, 1];
  return [left, right, SURROUND_DOWNMIX_GAIN];
}

/**
 * Folds one `f32-planar` audio plane into reusable stereo staging buffers using
 * ITU-R BS.775 `-3 dB` downmix coefficients for center and surround channels.
 */
export function accumulatePlaneToStereo(
  planeIndex: number,
  channelCount: number,
  planeScratch: Float32Array,
  frameCount: number,
  sampleLeft: Float32Array,
  sampleRight: Float32Array,
): void {
  const target = resolvePlaneTarget(planeIndex, channelCount, sampleLeft, sampleRight);
  if (target !== null) {
    addScaledToChannels(planeScratch, frameCount, target[0], target[1], target[2]);
  }
}

function adaptMediabunnySample(raw: AudioSample): AudioSampleHandle {
  return {
    format: raw.format,
    sampleRate: raw.sampleRate,
    numberOfFrames: raw.numberOfFrames,
    numberOfChannels: raw.numberOfChannels,
    timestampSec: raw.timestamp,
    durationSec: raw.duration,
    copyTo: (dest, opts) => raw.copyTo(dest, opts),
    close: () => raw.close(),
  };
}

async function* iterateAdaptedSamples(
  sampleSink: AudioSampleSink,
  startSec: number,
  endSec: number,
): AsyncIterable<AudioSampleHandle> {
  const iterator = sampleSink.samples(startSec, endSec)[Symbol.asyncIterator]();
  try {
    for (let sampleIdx = 0; sampleIdx < MAX_BACKEND_SAMPLES; sampleIdx += 1) {
      const next = await iterator.next();
      if (next.done) return;
      yield adaptMediabunnySample(next.value);
    }
    throw new RangeError(`Audio backend exceeded ${MAX_BACKEND_SAMPLES} samples in one query.`);
  } finally {
    await iterator.return?.();
  }
}

/**
 * Default Mediabunny backend wrapping `Input` + `BlobSource` + `AudioSampleSink`.
 * Locks sample timestamps and durations strictly to seconds (`AudioSampleHandle`).
 */
export function createMediabunnyAudioBackend(): IAudioDecoderBackend {
  return {
    async openTrackSink(source: Blob, signal?: AbortSignal): Promise<IOpenAudioTrackSink> {
      throwIfAborted(signal);
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(source) });
      try {
        const audioTrack = await input.getPrimaryAudioTrack();
        throwIfAborted(signal);
        if (audioTrack === null) return { sink: null, dispose: () => input.dispose() };
        const sampleSink = new AudioSampleSink(audioTrack);
        return {
          sink: {
            samples: (startSec, endSec) => iterateAdaptedSamples(sampleSink, startSec, endSec),
          },
          dispose: () => input.dispose(),
        };
      } catch (error) {
        input.dispose();
        throw error;
      }
    },
  };
}
