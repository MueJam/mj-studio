export const WAV_MAX_DURATION_SEC = 600;
export const WAV_HEADER_BYTES = 44;

export interface StereoPcmWindow {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly frameCount: number;
}

/** Encodes a 44-byte RIFF/WAVE PCM16 stereo header. */
export function buildWavHeader44(totalFrames: number, sampleRateHz: number): Uint8Array {
  const numChannels = 2;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRateHz * blockAlign;
  const dataBytes = totalFrames * blockAlign;
  const buf = new ArrayBuffer(WAV_HEADER_BYTES);
  const view = new DataView(buf);
  const writeAscii = (offset: number, value: string): void => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  return new Uint8Array(buf);
}

/** Converts one planar stereo Float32 window into interleaved Int16 little-endian PCM bytes. */
export function encodeStereoWindowToPcm16(window: StereoPcmWindow): Uint8Array<ArrayBuffer> {
  const frames = Math.max(0, window.frameCount);
  const out = new Uint8Array(new ArrayBuffer(frames * 4));
  const view = new DataView(out.buffer);
  for (let i = 0; i < frames; i += 1) {
    const l = clampUnitSample(window.left[i] ?? 0);
    const r = clampUnitSample(window.right[i] ?? 0);
    view.setInt16(i * 4, Math.round(l * 32_767), true);
    view.setInt16(i * 4 + 2, Math.round(r * 32_767), true);
  }
  return out;
}

function clampUnitSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  return Math.max(-1, Math.min(1, sample));
}

/**
 * Guard #5: Streams window chunks into Blob parts (never allocates a single contiguous 115 MiB buffer).
 */
export function assembleWavBlob(
  chunks: readonly Uint8Array<ArrayBuffer>[],
  totalFrames: number,
  sampleRateHz: number,
): Blob {
  const header = buildWavHeader44(totalFrames, sampleRateHz);
  const parts: BlobPart[] = [header as Uint8Array<ArrayBuffer>, ...chunks];
  return new Blob(parts, { type: "audio/wav" });
}
