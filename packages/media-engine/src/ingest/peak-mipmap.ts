import type {
  AudioChunkSampleView,
  IAudioChunkSource,
  IIngestBlobStore,
  IngestAudioMetadata,
  PeakMipmapHeader,
  PeakMipmapPyramid,
  PeakMipmapWriteResult,
} from "./types";

export const BASE_PEAK_BLOCK_SAMPLES = 256;
export const MAX_MIPMAP_LEVELS = 8;
/** Little-endian `"MJPK"` magic (`0x4d, 0x4a, 0x50, 0x4b`). */
export const MJPK_MAGIC = 0x4b504a4d;
export const MJPK_HEADER_BYTES = 32;

const MJPK_FORMAT_VERSION = 1;
const DEFAULT_MAX_CHUNKS = 1_000_000;
const DEFAULT_SCRATCH_FRAMES = 4096;
const BYTES_PER_U32 = 4;
const BYTES_PER_F32 = 4;
const MAX_U32 = 0xffff_ffff;

/** Options controlling chunked streaming peak mipmap extraction. */
export interface ExtractPeakMipmapsOptions {
  readonly baseBlockSamples?: number;
  readonly maxChunks?: number;
  readonly signal?: AbortSignal;
}

/** Parameters for extracting, encoding, and persisting asset waveform peaks. */
export interface WriteAssetPeakMipmapsParams {
  readonly assetSha256: string;
  readonly audioMetadata: IngestAudioMetadata | null;
  readonly source: Blob;
  readonly audioSource: IAudioChunkSource;
  readonly blobStore: Pick<IIngestBlobStore, "writePeaks">;
  readonly baseBlockSamples?: number;
  readonly maxChunks?: number;
  readonly signal?: AbortSignal;
}

interface PeakAccumulatorState {
  readonly baseBlockSamples: number;
  sampleRateHz: number;
  sourceChannelCount: number;
  totalSamples: number;
  samplesInCurrentBlock: number;
  currentBlockPeak: number;
  readonly level0Blocks: number[];
  scratch: Float32Array;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Peak mipmap extraction aborted", "AbortError");
  }
}

function assertPosInt(value: number, label: string, maxVal = MAX_U32): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > maxVal) {
    throw new RangeError(`${label} must be an integer in [1, ${maxVal}], got ${value}`);
  }
  return value;
}

function recordCompletedBlock(level0Blocks: number[], blockIndex: number, peak: number): void {
  if (blockIndex === level0Blocks.length) {
    level0Blocks.push(peak);
    return;
  }
  const existing = level0Blocks[blockIndex] ?? 0;
  if (peak > existing) {
    level0Blocks[blockIndex] = peak;
  }
}

function accumulateChannelPlane(
  scratch: Float32Array,
  frameCount: number,
  state: PeakAccumulatorState,
  startBlockIndex: number,
  initialPeak: number,
): { readonly samplesInBlock: number; readonly trailingPeak: number } {
  let blockIndex = startBlockIndex;
  let samplesInBlock = state.samplesInCurrentBlock;
  let peak = initialPeak;

  for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
    const absSample = Math.abs(scratch[frameIndex] ?? 0);
    if (absSample > peak) {
      peak = absSample;
    }
    samplesInBlock += 1;
    if (samplesInBlock === state.baseBlockSamples) {
      recordCompletedBlock(state.level0Blocks, blockIndex, peak);
      blockIndex += 1;
      samplesInBlock = 0;
      peak = 0;
    }
  }
  return { samplesInBlock, trailingPeak: peak };
}

function syncChunkMetadataAndScratch(
  chunk: AudioChunkSampleView,
  state: PeakAccumulatorState,
): void {
  const channelCount = chunk.numberOfChannels;
  const frameCount = chunk.numberOfFrames;
  if (!Number.isSafeInteger(state.totalSamples + frameCount)) {
    throw new RangeError("Total audio sample count exceeds Number.MAX_SAFE_INTEGER");
  }
  if (state.totalSamples === 0) {
    state.sampleRateHz = assertPosInt(Math.round(chunk.sampleRate), "sampleRateHz");
    state.sourceChannelCount = channelCount;
  } else if (channelCount > state.sourceChannelCount) {
    state.sourceChannelCount = channelCount;
  }
  if (frameCount > state.scratch.length) {
    state.scratch = new Float32Array(frameCount);
  }
}

function processAudioChunk(chunk: AudioChunkSampleView, state: PeakAccumulatorState): void {
  syncChunkMetadataAndScratch(chunk, state);
  const channelCount = chunk.numberOfChannels;
  const frameCount = chunk.numberOfFrames;
  const startBlockIndex = state.level0Blocks.length;
  let nextSamplesInBlock = state.samplesInCurrentBlock;
  let trailingPeak = 0;

  for (let planeIndex = 0; planeIndex < channelCount; planeIndex += 1) {
    chunk.copyTo(state.scratch, { planeIndex, format: "f32-planar" });
    const initPeak = planeIndex === 0 ? state.currentBlockPeak : 0;
    const res = accumulateChannelPlane(state.scratch, frameCount, state, startBlockIndex, initPeak);
    nextSamplesInBlock = res.samplesInBlock;
    if (planeIndex === 0 || res.trailingPeak > trailingPeak) {
      trailingPeak = res.trailingPeak;
    }
  }

  state.totalSamples += frameCount;
  state.samplesInCurrentBlock = nextSamplesInBlock;
  state.currentBlockPeak = nextSamplesInBlock > 0 ? trailingPeak : 0;
}

function downsamplePeakLevel(previousLevel: Float32Array): Float32Array {
  const nextLength = Math.ceil(previousLevel.length / 2);
  const nextLevel = new Float32Array(nextLength);
  for (let index = 0; index < nextLength; index += 1) {
    const leftIndex = index * 2;
    const leftPeak = previousLevel[leftIndex] ?? 0;
    const rightIndex = leftIndex + 1;
    const rightPeak = rightIndex < previousLevel.length ? (previousLevel[rightIndex] ?? 0) : 0;
    nextLevel[index] = Math.max(leftPeak, rightPeak);
  }
  return nextLevel;
}

function buildMipmapPyramid(state: PeakAccumulatorState): PeakMipmapPyramid {
  if (state.samplesInCurrentBlock > 0) {
    state.level0Blocks.push(state.currentBlockPeak);
  }
  const levels: Float32Array[] = [new Float32Array(state.level0Blocks)];
  while (levels.length < MAX_MIPMAP_LEVELS) {
    const current = levels[levels.length - 1];
    if (!current || current.length <= 1) {
      break;
    }
    levels.push(downsamplePeakLevel(current));
  }
  return {
    header: {
      baseBlockSamples: state.baseBlockSamples,
      sampleRateHz: state.sampleRateHz,
      sourceChannelCount: state.sourceChannelCount,
      levelCount: levels.length,
      totalSamples: state.totalSamples,
      levelBlockCounts: levels.map((level) => level.length),
    },
    levels,
  };
}

function consumeSingleChunk(
  chunk: AudioChunkSampleView,
  state: PeakAccumulatorState,
  chunkIndex: number,
  maxChunks: number,
  signal?: AbortSignal,
): void {
  try {
    throwIfAborted(signal);
    if (chunkIndex > maxChunks) {
      throw new RangeError(`Audio chunk count exceeded maxChunks (${maxChunks})`);
    }
    if (chunk.numberOfChannels > 0 && chunk.numberOfFrames > 0) {
      processAudioChunk(chunk, state);
    }
  } finally {
    chunk.close();
  }
}

/**
 * Streams decoded `AudioData` chunks into a mono-merged (`max |sample|`) peak mipmap pyramid.
 * Reuses a single `Float32Array` scratch buffer across chunks and closes every handle in `try/finally`.
 */
export async function extractChunkedPeakMipmaps(
  chunks: AsyncIterable<AudioChunkSampleView>,
  options?: ExtractPeakMipmapsOptions,
): Promise<PeakMipmapPyramid | null> {
  const rawBlock = options?.baseBlockSamples ?? BASE_PEAK_BLOCK_SAMPLES;
  const rawMax = options?.maxChunks ?? DEFAULT_MAX_CHUNKS;
  const baseBlockSamples = assertPosInt(rawBlock, "baseBlockSamples");
  const maxChunks = assertPosInt(rawMax, "maxChunks", Number.MAX_SAFE_INTEGER);
  throwIfAborted(options?.signal);

  const state: PeakAccumulatorState = {
    baseBlockSamples,
    sampleRateHz: 0,
    sourceChannelCount: 0,
    totalSamples: 0,
    samplesInCurrentBlock: 0,
    currentBlockPeak: 0,
    level0Blocks: [],
    scratch: new Float32Array(DEFAULT_SCRATCH_FRAMES),
  };

  let chunkCount = 0;
  for await (const chunk of chunks) {
    chunkCount += 1;
    consumeSingleChunk(chunk, state, chunkCount, maxChunks, options?.signal);
  }
  return state.totalSamples === 0 ? null : buildMipmapPyramid(state);
}

function validatePyramidForEncode(pyramid: PeakMipmapPyramid): number {
  const { header, levels } = pyramid;
  assertPosInt(header.baseBlockSamples, "baseBlockSamples");
  assertPosInt(header.sampleRateHz, "sampleRateHz");
  assertPosInt(header.sourceChannelCount, "sourceChannelCount");
  assertPosInt(header.levelCount, "levelCount", MAX_MIPMAP_LEVELS);
  if (!Number.isSafeInteger(header.totalSamples) || header.totalSamples < 0) {
    throw new RangeError(`totalSamples must be safe non-negative int, got ${header.totalSamples}`);
  }
  if (levels.length !== header.levelCount || header.levelBlockCounts.length !== header.levelCount) {
    throw new RangeError("Pyramid levelCount must match levels and levelBlockCounts lengths");
  }

  let totalBlockCount = 0;
  for (let index = 0; index < header.levelCount; index += 1) {
    const level = levels[index];
    const expectedCount = header.levelBlockCounts[index];
    if (!level || expectedCount === undefined || level.length !== expectedCount) {
      throw new RangeError(`Level ${index} length does not match levelBlockCounts[${index}]`);
    }
    assertPosInt(expectedCount, `levelBlockCounts[${index}]`);
    totalBlockCount += expectedCount;
  }
  return totalBlockCount;
}

/** Encodes a `PeakMipmapPyramid` into the 32-byte-aligned little-endian `MJPK` v1 binary format. */
export function encodePeakMipmapBinary(pyramid: PeakMipmapPyramid): Uint8Array {
  const totalBlockCount = validatePyramidForEncode(pyramid);
  const { header, levels } = pyramid;
  const totalBytes =
    MJPK_HEADER_BYTES + header.levelCount * BYTES_PER_U32 + totalBlockCount * BYTES_PER_F32;
  const buffer = new Uint8Array(totalBytes);
  const view = new DataView(buffer.buffer);

  view.setUint32(0, MJPK_MAGIC, true);
  view.setUint32(4, MJPK_FORMAT_VERSION, true);
  view.setUint32(8, header.baseBlockSamples, true);
  view.setUint32(12, header.sampleRateHz, true);
  view.setUint32(16, header.sourceChannelCount, true);
  view.setUint32(20, header.levelCount, true);
  view.setBigUint64(24, BigInt(header.totalSamples), true);

  let cursorBytes = MJPK_HEADER_BYTES;
  for (const blockCount of header.levelBlockCounts) {
    view.setUint32(cursorBytes, blockCount, true);
    cursorBytes += BYTES_PER_U32;
  }

  for (const level of levels) {
    for (let sampleIndex = 0; sampleIndex < level.length; sampleIndex += 1) {
      view.setFloat32(cursorBytes, level[sampleIndex] ?? 0, true);
      cursorBytes += BYTES_PER_F32;
    }
  }
  return buffer;
}

function readLevelBlockCounts(
  view: DataView,
  levelCount: number,
  byteLength: number,
): readonly number[] {
  const payloadOffsetBytes = MJPK_HEADER_BYTES + levelCount * BYTES_PER_U32;
  if (byteLength < payloadOffsetBytes) {
    throw new RangeError("MJPK binary truncated before levelBlockCounts table");
  }

  const levelBlockCounts: number[] = [];
  let totalBlockCount = 0;
  for (let index = 0; index < levelCount; index += 1) {
    const count = assertPosInt(
      view.getUint32(MJPK_HEADER_BYTES + index * BYTES_PER_U32, true),
      `levelBlockCounts[${index}]`,
    );
    levelBlockCounts.push(count);
    totalBlockCount += count;
  }

  const expectedByteLength = payloadOffsetBytes + totalBlockCount * BYTES_PER_F32;
  if (byteLength !== expectedByteLength) {
    throw new RangeError(
      `MJPK byteLength mismatch: expected ${expectedByteLength}, got ${byteLength}`,
    );
  }
  return levelBlockCounts;
}

function decodeValidatedHeader(view: DataView, byteLength: number): PeakMipmapHeader {
  if (byteLength < MJPK_HEADER_BYTES) {
    throw new RangeError(`MJPK binary too short: ${byteLength} bytes`);
  }
  if (view.getUint32(0, true) !== MJPK_MAGIC) {
    throw new Error("Invalid MJPK magic header");
  }
  const version = view.getUint32(4, true);
  if (version !== MJPK_FORMAT_VERSION) {
    throw new Error(`Unsupported MJPK version: ${version}`);
  }
  const totalSamplesBigInt = view.getBigUint64(24, true);
  if (totalSamplesBigInt > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("MJPK totalSamples exceeds Number.MAX_SAFE_INTEGER");
  }

  const levelCount = assertPosInt(view.getUint32(20, true), "levelCount", MAX_MIPMAP_LEVELS);
  return {
    baseBlockSamples: assertPosInt(view.getUint32(8, true), "baseBlockSamples"),
    sampleRateHz: assertPosInt(view.getUint32(12, true), "sampleRateHz"),
    sourceChannelCount: assertPosInt(view.getUint32(16, true), "sourceChannelCount"),
    levelCount,
    totalSamples: Number(totalSamplesBigInt),
    levelBlockCounts: readLevelBlockCounts(view, levelCount, byteLength),
  };
}

/** Decodes an `MJPK` v1 binary buffer cleanly across arbitrary unaligned `Uint8Array` views. */
export function decodePeakMipmapBinary(bytes: Uint8Array): PeakMipmapPyramid {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const header = decodeValidatedHeader(view, bytes.byteLength);
  let cursorBytes = MJPK_HEADER_BYTES + header.levelCount * BYTES_PER_U32;
  const levels: Float32Array[] = [];

  for (const blockCount of header.levelBlockCounts) {
    const level = new Float32Array(blockCount);
    for (let index = 0; index < blockCount; index += 1) {
      level[index] = view.getFloat32(cursorBytes, true);
      cursorBytes += BYTES_PER_F32;
    }
    levels.push(level);
  }
  return { header, levels };
}

/** Streams asset audio chunks into `MJPK` v1 peak mipmaps and writes them via `blobStore`. */
export async function writeAssetPeakMipmaps(
  params: WriteAssetPeakMipmapsParams,
): Promise<PeakMipmapWriteResult> {
  if (params.audioMetadata === null) {
    return { status: "skipped", reason: "no-audio-track" };
  }
  const chunks = params.audioSource.openAudioChunks(params.source, params.signal);
  const pyramid = await extractChunkedPeakMipmaps(chunks, {
    baseBlockSamples: params.baseBlockSamples,
    maxChunks: params.maxChunks,
    signal: params.signal,
  });
  if (pyramid === null) {
    return { status: "skipped", reason: "empty-audio" };
  }

  const mjpkBytes = encodePeakMipmapBinary(pyramid);
  await params.blobStore.writePeaks(params.assetSha256, mjpkBytes);
  return {
    status: "written",
    byteLength: mjpkBytes.byteLength,
    levelCount: pyramid.header.levelCount,
    totalSamples: pyramid.header.totalSamples,
  };
}
