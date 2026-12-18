import { describe, expect, it, vi } from "vitest";
import {
  AudioDecodeError,
  type AudioSampleHandle,
  type AudioStemClipSpec,
  assertCleanAudioSummary,
  ChunkAudioDecoder,
  createAudioHandleAuditor,
  DEFAULT_SAMPLE_RATE_HZ,
  type IAudioDecoderBackend,
  RollingChunkAudioMixer,
  SoftKneeDucker,
  SURROUND_DOWNMIX_GAIN,
} from "../../../src";

interface PacketSpec {
  readonly sampleRate: number;
  readonly timestampSec: number;
  readonly planes: readonly Float32Array[];
  readonly copyToOverride?: () => void;
}

function makeSampleHandle(spec: PacketSpec): AudioSampleHandle {
  const frameCount = spec.planes[0]?.length ?? 0;
  return {
    format: "f32-planar",
    sampleRate: spec.sampleRate,
    numberOfFrames: frameCount,
    numberOfChannels: spec.planes.length,
    timestampSec: spec.timestampSec,
    durationSec: frameCount / spec.sampleRate,
    copyTo(dest, opts) {
      if (spec.copyToOverride) {
        spec.copyToOverride();
        return;
      }
      const plane = spec.planes[opts.planeIndex];
      if (!plane) throw new RangeError(`Missing plane ${opts.planeIndex}`);
      dest.set(plane.subarray(0, dest.length));
    },
    close() {
      // Closed by ChunkAudioDecoder inside try/finally.
    },
  };
}

function buildConstantPackets(
  durationSec: number,
  sampleRate: number,
  packetFrames: number,
  buildPlanes: () => readonly Float32Array[],
): readonly PacketSpec[] {
  const totalFrames = Math.round(durationSec * sampleRate);
  const packets: PacketSpec[] = [];
  for (let frame = 0; frame < totalFrames; frame += packetFrames) {
    const len = Math.min(packetFrames, totalFrames - frame);
    const full = buildPlanes();
    const sliced = len === packetFrames ? full : full.map((ch) => ch.subarray(0, len));
    packets.push({ sampleRate, timestampSec: frame / sampleRate, planes: sliced });
  }
  return packets;
}

function createStemBackend(
  packetMap: ReadonlyMap<Blob, readonly PacketSpec[]>,
  hooks?: { readonly onDispose?: (blob: Blob) => void; readonly onReturn?: () => void },
): IAudioDecoderBackend {
  return {
    async openTrackSink(source: Blob) {
      const packets = packetMap.get(source);
      if (!packets) return { sink: null, dispose: () => hooks?.onDispose?.(source) };
      return {
        sink: {
          samples(startSec, endSec) {
            return {
              [Symbol.asyncIterator]() {
                const selected = packets.filter((p) => {
                  const pDur = (p.planes[0]?.length ?? 0) / p.sampleRate;
                  return p.timestampSec + pDur > startSec && p.timestampSec < endSec;
                });
                let idx = 0;
                return {
                  async next() {
                    const spec = selected[idx];
                    if (!spec) return { value: undefined, done: true as const };
                    idx += 1;
                    return { value: makeSampleHandle(spec), done: false as const };
                  },
                  async return() {
                    hooks?.onReturn?.();
                    return { value: undefined, done: true as const };
                  },
                };
              },
            };
          },
        },
        dispose: () => hooks?.onDispose?.(source),
      };
    },
  };
}

function computeRmsSlice(buf: Float32Array, start: number, end: number): number {
  let sumSq = 0;
  const count = end - start;
  for (let i = start; i < end; i += 1) {
    const v = buf[i] ?? 0;
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / Math.max(1, count));
}

describe("T-015 audio/dsp barrel integration", () => {
  it("mixes 10s of 5.1 dialogue ducking stereo music across 3s chunks with 0 leaked handles", async () => {
    const fs = DEFAULT_SAMPLE_RATE_HZ;
    const chunkFrames = 3 * fs;
    const voiceBlob = new Blob(["voice-5.1"]);
    const musicBlob = new Blob(["music-stereo"]);

    const voicePackets = buildConstantPackets(6, fs, 1024, () => {
      const zero = new Float32Array(1024);
      const center = new Float32Array(1024).fill(0.8);
      return [zero, zero, center, zero, zero, zero];
    });
    const musicPackets = buildConstantPackets(7, fs, 1024, () => [
      new Float32Array(1024).fill(0.5),
      new Float32Array(1024).fill(0.5),
    ]);

    const disposeCalls: Blob[] = [];
    const auditor = createAudioHandleAuditor(1);
    const backend = createStemBackend(
      new Map([
        [voiceBlob, voicePackets],
        [musicBlob, musicPackets],
      ]),
      { onDispose: (blob) => disposeCalls.push(blob) },
    );
    const decoder = new ChunkAudioDecoder(backend, auditor);
    const ducker = new SoftKneeDucker({
      thresholdDb: -20,
      ratio: 4,
      kneeWidthDb: 6,
      attackMs: 15,
      releaseMs: 250,
      lookaheadMs: 80,
    });
    const mixer = new RollingChunkAudioMixer({ decoder, ducker, sampleRateHz: fs });

    const stems: readonly AudioStemClipSpec[] = [
      {
        stemId: "voice-fc",
        role: "voice",
        source: voiceBlob,
        timelineStartFrame: 0,
        sourceStartFrame: 0,
        frameCount: 6 * fs,
      },
      {
        stemId: "music-bed",
        role: "music",
        source: musicBlob,
        timelineStartFrame: 3 * fs,
        sourceStartFrame: 0,
        frameCount: 7 * fs,
      },
    ];

    const chunk1 = await mixer.mixWindowAtFrame({
      startFrame: 0,
      frameCount: chunkFrames,
      stems,
      duckingEnabled: true,
    });
    const expectedVoice = 0.8 * SURROUND_DOWNMIX_GAIN;
    expect(chunk1.left[0]).toBeCloseTo(expectedVoice, 4);
    expect(chunk1.right[0]).toBeCloseTo(expectedVoice, 4);
    expect(ducker.envelopeLin).toBeGreaterThan(0.5);

    const chunk2 = await mixer.mixWindowAtFrame({
      startFrame: chunkFrames,
      frameCount: chunkFrames,
      stems,
      duckingEnabled: true,
    });
    // Because advanceEnvelopeOnly warmed the envelope during chunk 1, frame 0 is already ducked.
    const unduckedPlusVoice = expectedVoice + 0.5;
    expect(chunk2.left[0] ?? 0).toBeLessThan(unduckedPlusVoice - 0.15);
    expect(chunk2.left[0] ?? 0).toBeGreaterThan(expectedVoice + 0.05);

    // Voice ends at 6s; music continues through 10s so chunk 4 (9..10s) should recover near 0.5.
    await mixer.mixWindowAtFrame({
      startFrame: 2 * chunkFrames,
      frameCount: chunkFrames,
      stems,
      duckingEnabled: true,
    });
    const chunk4 = await mixer.mixWindowAtFrame({
      startFrame: 3 * chunkFrames,
      frameCount: fs,
      stems,
      duckingEnabled: true,
    });
    const tailRms = computeRmsSlice(chunk4.left, fs - 4096, fs);
    expect(tailRms).toBeGreaterThan(0.49);
    expect(tailRms).toBeLessThanOrEqual(0.501);

    const summary = auditor.getSummary();
    expect(summary.openedHandles).toBeGreaterThan(0);
    assertCleanAudioSummary(summary, 1);

    // Removing voice stem evicts only voice; dispose frees remaining music sink.
    await mixer.mixWindowAtFrame({
      startFrame: 3 * chunkFrames,
      frameCount: 1024,
      stems: [stems[1] as AudioStemClipSpec],
      duckingEnabled: true,
    });
    expect(disposeCalls).toEqual([voiceBlob]);
    mixer.dispose();
    expect(disposeCalls).toEqual([voiceBlob, musicBlob]);
  });

  it("propagates AudioDecodeError loudly and preserves AbortError with zero leaked handles", async () => {
    const fs = DEFAULT_SAMPLE_RATE_HZ;
    const corruptBlob = new Blob(["corrupt"]);
    const okBlob = new Blob(["ok"]);
    const returnSpy = vi.fn();
    const auditor = createAudioHandleAuditor(1);
    const backend = createStemBackend(
      new Map([
        [
          corruptBlob,
          [
            {
              sampleRate: fs,
              timestampSec: 0,
              planes: [new Float32Array(256)],
              copyToOverride: () => {
                throw new Error("CRC failure");
              },
            },
          ],
        ],
        [
          okBlob,
          buildConstantPackets(1, fs, 256, () => [
            new Float32Array(256).fill(0.25),
            new Float32Array(256).fill(0.25),
          ]),
        ],
      ]),
      { onReturn: returnSpy },
    );

    const decoder = new ChunkAudioDecoder(backend, auditor);
    const ducker = new SoftKneeDucker({ thresholdDb: -20, ratio: 4, kneeWidthDb: 6 });
    const mixer = new RollingChunkAudioMixer({ decoder, ducker, sampleRateHz: fs });

    await expect(
      mixer.mixWindowAtFrame({
        startFrame: 0,
        frameCount: 256,
        stems: [
          {
            stemId: "bad-stem",
            role: "voice",
            source: corruptBlob,
            timelineStartFrame: 0,
            sourceStartFrame: 0,
            frameCount: 256,
          },
        ],
        duckingEnabled: false,
      }),
    ).rejects.toBeInstanceOf(AudioDecodeError);

    const ac = new AbortController();
    const okDecoder = new ChunkAudioDecoder(
      {
        async openTrackSink() {
          return {
            sink: {
              samples() {
                return {
                  [Symbol.asyncIterator]() {
                    let count = 0;
                    return {
                      async next() {
                        count += 1;
                        if (count === 2) ac.abort();
                        return {
                          value: makeSampleHandle({
                            sampleRate: fs,
                            timestampSec: (count - 1) * (256 / fs),
                            planes: [new Float32Array(256).fill(0.25)],
                          }),
                          done: false as const,
                        };
                      },
                      async return() {
                        returnSpy();
                        return { value: undefined, done: true as const };
                      },
                    };
                  },
                };
              },
            },
            dispose: () => undefined,
          };
        },
      },
      auditor,
    );
    const abortMixer = new RollingChunkAudioMixer({ decoder: okDecoder, ducker, sampleRateHz: fs });
    await expect(
      abortMixer.mixWindowAtFrame({
        startFrame: 0,
        frameCount: 1024,
        stems: [
          {
            stemId: "ok-stem",
            role: "other",
            source: okBlob,
            timelineStartFrame: 0,
            sourceStartFrame: 0,
            frameCount: 1024,
          },
        ],
        duckingEnabled: false,
        signal: ac.signal,
      }),
    ).rejects.toMatchObject({ name: "AbortError" });

    assertCleanAudioSummary(auditor.getSummary(), 1);
    // Once on AudioDecodeError (corrupt stem), once on AbortError (mid-stream cancel).
    expect(returnSpy).toHaveBeenCalledTimes(2);

    // Undersized sidechain buffer fails loudly with RangeError.
    const tiny = new Float32Array(8);
    expect(() => ducker.advanceEnvelopeOnly(tiny, tiny, 16)).toThrow(RangeError);
    // Malformed sample metadata throws AudioDecodeError and closes handle cleanly.
    const badMetaDecoder = new ChunkAudioDecoder(
      {
        async openTrackSink() {
          return {
            sink: {
              async *samples() {
                yield makeSampleHandle({
                  sampleRate: Number.NaN,
                  timestampSec: 0,
                  planes: [new Float32Array(64)],
                });
              },
            },
            dispose: () => undefined,
          };
        },
      },
      auditor,
    );
    await expect(
      badMetaDecoder.decodeStereoWindow({
        stemId: "bad-meta",
        source: corruptBlob,
        sourceStartFrame: 0,
        frameCount: 64,
        targetSampleRateHz: fs,
        targetLeft: new Float32Array(64),
        targetRight: new Float32Array(64),
      }),
    ).rejects.toBeInstanceOf(AudioDecodeError);
    assertCleanAudioSummary(auditor.getSummary(), 1);
    badMetaDecoder.dispose();
    abortMixer.dispose();
    mixer.dispose();
  });
});
