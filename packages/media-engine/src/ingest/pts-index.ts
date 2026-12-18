import type {
  OrthogonalRotationDeg,
  RationalFraction,
  RawPacketDescriptor,
  VfrLookupResult,
  VfrPacketEntry,
  VfrSampleIndex,
} from "./types";

/** Exact Flicks per second (`705,600,000 Hz`, integer-divisible by all standard frame/audio rates). */
export const FLICKS_PER_SECOND = 705_600_000;

/** Default bounded upper limit on packets indexed per media track. */
export const DEFAULT_MAX_INDEX_PACKETS = 2_000_000;

/** Minimum duration spread in Flicks (`2 ms`) required to distinguish true VFR from 1 ms container jitter. */
export const VFR_MIN_DURATION_DELTA_FLICKS = 1_411_200;

/** Minimum relative duration spread (`> 5%` of median) required to flag a track as VFR. */
export const VFR_RELATIVE_JITTER_THRESHOLD = 0.05;

const FLICKS_PER_SECOND_BIGINT = BigInt(FLICKS_PER_SECOND);
const MAX_INT53_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

interface MutableVfrEntry {
  ptsFlicks: number;
  durationFlicks: number;
  endFlicks: number;
  decodeIndex: number;
  keyframeDecodeIndex: number;
  isKeyFrame: boolean;
  isPreRoll: boolean;
}

function assertInt53BigInt(flicksBig: bigint, label: string): number {
  if (flicksBig > MAX_INT53_BIGINT || flicksBig < -MAX_INT53_BIGINT) {
    throw new RangeError(`${label} exceeds safe int53 Flicks range: ${flicksBig.toString()}`);
  }
  return flicksBig === 0n ? 0 : Number(flicksBig);
}

/**
 * Converts seconds to exact `int53` Flicks using split whole/fractional `BigInt` math
 * to prevent float precision loss on large timestamps and preserve negative pre-roll.
 */
export function secondsToFlicks(seconds: number): number {
  if (!Number.isFinite(seconds)) {
    throw new RangeError(`seconds must be a finite number, received ${String(seconds)}`);
  }

  const wholeSec = Math.trunc(seconds);
  const fractionalSec = seconds - wholeSec;
  const wholeFlicks = BigInt(wholeSec) * FLICKS_PER_SECOND_BIGINT;
  const fractionalFlicks = BigInt(Math.round(fractionalSec * FLICKS_PER_SECOND));
  return assertInt53BigInt(wholeFlicks + fractionalFlicks, "secondsToFlicks");
}

/** Converts an exact integer rational `num / den` seconds value to `int53` Flicks. */
export function rationalToFlicks(num: number, den: number): number {
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || den === 0) {
    throw new RangeError(`Invalid rational (${String(num)} / ${String(den)})`);
  }

  const numBig = BigInt(num);
  const denBig = BigInt(den);
  const absDen = denBig < 0n ? -denBig : denBig;
  const absNumerator = (numBig < 0n ? -numBig : numBig) * FLICKS_PER_SECOND_BIGINT;
  const quotient = absNumerator / absDen;
  const remainder = absNumerator % absDen;
  const roundedAbs = remainder * 2n >= absDen ? quotient + 1n : quotient;
  const isNegative = numBig < 0n !== denBig < 0n;
  const signedFlicks = isNegative ? -roundedAbs : roundedAbs;
  return assertInt53BigInt(signedFlicks, "rationalToFlicks");
}

/** Normalizes arbitrary rotation input into canonical orthogonal degrees (`0 | 90 | 180 | 270`). */
export function normalizeRotationDeg(raw: unknown): OrthogonalRotationDeg {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return 0;
  }

  const snappedDeg = Math.round(raw / 90) * 90;
  const normalizedDeg = ((snappedDeg % 360) + 360) % 360;
  switch (normalizedDeg) {
    case 90:
      return 90;
    case 180:
      return 180;
    case 270:
      return 270;
    default:
      return 0;
  }
}

/**
 * Single authoritative display dimension formula:
 * normalizes Pixel Aspect Ratio (PAR) first, then swaps width/height for `90`/`270` `tkhd` rotation.
 */
export function computeMasterDisplayDimensions(
  codedWidthPx: number,
  codedHeightPx: number,
  rotationDeg: OrthogonalRotationDeg,
  par: RationalFraction,
): { readonly masterWidthPx: number; readonly masterHeightPx: number } {
  if (
    !Number.isFinite(codedWidthPx) ||
    !Number.isFinite(codedHeightPx) ||
    codedWidthPx <= 0 ||
    codedHeightPx <= 0
  ) {
    throw new RangeError(
      `Coded dimensions must be positive finite numbers (${codedWidthPx}x${codedHeightPx})`,
    );
  }
  if (!Number.isFinite(par.num) || !Number.isFinite(par.den) || par.num <= 0 || par.den <= 0) {
    throw new RangeError(`PAR must be positive finite numbers (${par.num}:${par.den})`);
  }

  const parWidthPx = Math.round(codedWidthPx * (par.num / par.den));
  const parHeightPx = Math.round(codedHeightPx);
  if (rotationDeg === 90 || rotationDeg === 270) {
    return { masterWidthPx: parHeightPx, masterHeightPx: parWidthPx };
  }
  return { masterWidthPx: parWidthPx, masterHeightPx: parHeightPx };
}

function collectDecodeEntries(rawPackets: readonly RawPacketDescriptor[]): {
  readonly entries: MutableVfrEntry[];
  readonly maxGopFrames: number;
} {
  const entries: MutableVfrEntry[] = [];
  let lastKeyframeDecodeIndex = -1;
  let currentGopFrames = 0;
  let maxGopFrames = 0;

  for (let decodeIndex = 0; decodeIndex < rawPackets.length; decodeIndex += 1) {
    const packet = rawPackets[decodeIndex];
    if (!packet) {
      continue;
    }
    if (!Number.isFinite(packet.durationSec)) {
      throw new RangeError(`Packet ${decodeIndex} has non-finite durationSec`);
    }

    if (packet.isKeyFrame) {
      maxGopFrames = Math.max(maxGopFrames, currentGopFrames);
      currentGopFrames = 1;
      lastKeyframeDecodeIndex = decodeIndex;
    } else {
      currentGopFrames += 1;
    }

    const ptsFlicks = secondsToFlicks(packet.timestampSec);
    const durationFlicks = packet.durationSec > 0 ? secondsToFlicks(packet.durationSec) : 0;
    entries.push({
      ptsFlicks,
      durationFlicks,
      endFlicks: ptsFlicks + durationFlicks,
      decodeIndex,
      keyframeDecodeIndex: lastKeyframeDecodeIndex,
      isKeyFrame: packet.isKeyFrame,
      isPreRoll: false,
    });
  }

  return { entries, maxGopFrames: Math.max(maxGopFrames, currentGopFrames) };
}

function sortPresentationIndices(entries: readonly MutableVfrEntry[]): Int32Array {
  const indices = new Int32Array(entries.length);
  for (let idx = 0; idx < entries.length; idx += 1) {
    indices[idx] = idx;
  }

  indices.sort((leftDecodeIdx, rightDecodeIdx) => {
    const leftEntry = entries[leftDecodeIdx];
    const rightEntry = entries[rightDecodeIdx];
    if (!leftEntry || !rightEntry) {
      return 0;
    }
    if (leftEntry.ptsFlicks < rightEntry.ptsFlicks) {
      return -1;
    }
    if (leftEntry.ptsFlicks > rightEntry.ptsFlicks) {
      return 1;
    }
    return leftEntry.decodeIndex - rightEntry.decodeIndex;
  });

  return indices;
}

function computeVfrFlag(positiveDurationsFlicks: number[]): boolean {
  const count = positiveDurationsFlicks.length;
  if (count < 3) {
    return false;
  }

  positiveDurationsFlicks.sort((a, b) => a - b);
  const minDurFlicks = positiveDurationsFlicks[0] ?? 0;
  const maxDurFlicks = positiveDurationsFlicks[count - 1] ?? 0;
  const midIdx = Math.floor(count / 2);
  const midVal = positiveDurationsFlicks[midIdx] ?? 0;
  const prevMidVal = positiveDurationsFlicks[midIdx - 1] ?? midVal;
  const medianDurFlicks = count % 2 === 1 ? midVal : (prevMidVal + midVal) / 2;

  const spreadFlicks = maxDurFlicks - minDurFlicks;
  return (
    medianDurFlicks > 0 &&
    spreadFlicks / medianDurFlicks > VFR_RELATIVE_JITTER_THRESHOLD &&
    spreadFlicks > VFR_MIN_DURATION_DELTA_FLICKS
  );
}

function backfillDurationFromNext(
  curr: MutableVfrEntry,
  nextEntry: MutableVfrEntry | undefined,
): void {
  if (curr.durationFlicks > 0 || !nextEntry) {
    return;
  }
  const inferredDurationFlicks = nextEntry.ptsFlicks - curr.ptsFlicks;
  if (inferredDurationFlicks > 0) {
    curr.durationFlicks = inferredDurationFlicks;
  }
}

function getMutableEntryAt(
  entries: MutableVfrEntry[],
  presentationOrderIndices: Int32Array,
  pos: number,
): MutableVfrEntry | undefined {
  const decodeIdx = presentationOrderIndices[pos];
  return decodeIdx !== undefined ? entries[decodeIdx] : undefined;
}

function finalizePresentationOrder(
  entries: MutableVfrEntry[],
  presentationOrderIndices: Int32Array,
): { readonly totalDurationFlicks: number; readonly isVfr: boolean } {
  const totalCount = presentationOrderIndices.length;
  const positiveDurationsFlicks: number[] = [];
  let maxEndFlicks = 0;

  for (let pos = 0; pos < totalCount; pos += 1) {
    const curr = getMutableEntryAt(entries, presentationOrderIndices, pos);
    if (!curr) {
      continue;
    }

    backfillDurationFromNext(curr, getMutableEntryAt(entries, presentationOrderIndices, pos + 1));
    curr.endFlicks = curr.ptsFlicks + curr.durationFlicks;
    curr.isPreRoll = curr.endFlicks <= 0;
    if (curr.isPreRoll) {
      continue;
    }

    maxEndFlicks = Math.max(maxEndFlicks, curr.endFlicks);
    if (pos < totalCount - 1 && curr.durationFlicks > 0) {
      positiveDurationsFlicks.push(curr.durationFlicks);
    }
  }

  return {
    totalDurationFlicks: maxEndFlicks,
    isVfr: computeVfrFlag(positiveDurationsFlicks),
  };
}

/** Builds a DOD decode/presentation VFR sample index from decode-order packet descriptors. */
export function buildVfrSampleIndex(
  rawPackets: readonly RawPacketDescriptor[],
  maxPackets = DEFAULT_MAX_INDEX_PACKETS,
): VfrSampleIndex {
  if (!Number.isInteger(maxPackets) || maxPackets < 0) {
    throw new RangeError(`maxPackets must be a non-negative integer, received ${maxPackets}`);
  }
  if (rawPackets.length > maxPackets) {
    throw new RangeError(`Packet count ${rawPackets.length} exceeds maxPackets ${maxPackets}`);
  }
  if (rawPackets.length === 0) {
    return {
      decodeEntries: [],
      presentationOrderIndices: new Int32Array(0),
      totalDurationFlicks: 0,
      maxGopFrames: 0,
      isVfr: false,
    };
  }

  const { entries, maxGopFrames } = collectDecodeEntries(rawPackets);
  const presentationOrderIndices = sortPresentationIndices(entries);
  const { totalDurationFlicks, isVfr } = finalizePresentationOrder(
    entries,
    presentationOrderIndices,
  );

  return {
    decodeEntries: entries,
    presentationOrderIndices,
    totalDurationFlicks,
    maxGopFrames,
    isVfr,
  };
}

function getPresentationEntry(
  decodeEntries: readonly VfrPacketEntry[],
  presentationOrderIndices: Int32Array,
  pos: number,
): VfrPacketEntry | undefined {
  const decodeIdx = presentationOrderIndices[pos];
  return decodeIdx !== undefined ? decodeEntries[decodeIdx] : undefined;
}

function findFirstNonPreRollPosition(
  decodeEntries: readonly VfrPacketEntry[],
  presentationOrderIndices: Int32Array,
): number {
  const count = presentationOrderIndices.length;
  for (let pos = 0; pos < count; pos += 1) {
    const entry = getPresentationEntry(decodeEntries, presentationOrderIndices, pos);
    if (entry && !entry.isPreRoll) {
      return pos;
    }
  }
  return count;
}

function binarySearchPresentationPosition(
  decodeEntries: readonly VfrPacketEntry[],
  presentationOrderIndices: Int32Array,
  firstNonPreRollPos: number,
  targetFlicks: number,
): number {
  let low = firstNonPreRollPos;
  let high = decodeEntries.length - 1;
  let bestPos = firstNonPreRollPos;

  while (low <= high) {
    const mid = low + ((high - low) >> 1);
    const candidate = getPresentationEntry(decodeEntries, presentationOrderIndices, mid);
    if (candidate && candidate.ptsFlicks <= targetFlicks) {
      bestPos = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return bestPos;
}

/**
 * Iterative O(log N) PTS lookup over non-pre-roll presentation entries,
 * returning the matched presentation entry, its position, and its decode-order IDR keyframe.
 */
export function lookupSampleAtFlicks(
  index: VfrSampleIndex,
  targetFlicks: number,
): VfrLookupResult | null {
  if (!Number.isFinite(targetFlicks)) {
    throw new RangeError(`targetFlicks must be finite, received ${String(targetFlicks)}`);
  }

  const { decodeEntries, presentationOrderIndices } = index;
  const firstNonPreRollPos = findFirstNonPreRollPosition(decodeEntries, presentationOrderIndices);
  if (firstNonPreRollPos >= decodeEntries.length) {
    return null;
  }

  const bestPos = binarySearchPresentationPosition(
    decodeEntries,
    presentationOrderIndices,
    firstNonPreRollPos,
    targetFlicks,
  );
  const entry = getPresentationEntry(decodeEntries, presentationOrderIndices, bestPos);
  if (!entry) {
    return null;
  }
  const keyframeEntry =
    entry.keyframeDecodeIndex >= 0 ? (decodeEntries[entry.keyframeDecodeIndex] ?? null) : null;

  return {
    entry,
    presentationPosition: bestPos,
    keyframeEntry,
  };
}
