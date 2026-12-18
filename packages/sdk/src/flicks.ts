/** Meta Flicks timebase ticks per second (`2^9 * 3^2 * 5^5 * 7^2`, `Eq. 1`). */
export const FLICKS_PER_SECOND = 705_600_000;

/** Maximum exact positive signed `int53` Flicks value (`147.75` days). */
export const MAX_FLICKS_INT53 = Number.MAX_SAFE_INTEGER;

/** Minimum exact negative signed `int53` Flicks value (`-147.75` days). */
export const MIN_FLICKS_INT53 = Number.MIN_SAFE_INTEGER;

const FLICKS_PER_SECOND_BIGINT = BigInt(FLICKS_PER_SECOND);
const FLICKS_PER_MS_BIGINT = BigInt(FLICKS_PER_SECOND / 1_000);
const MAX_INT53_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_INT53_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;
const NON_EMPTY_ID_MAX_LEN = 128;

/** Signed `int53` Flicks tick count (deltas, pre-roll offsets). */
export type Flicks = number & { readonly __brand: "Flicks" };

/** Non-negative `int53` Flicks tick count (`>= 0`, starts & source in-points). */
export type NonNegativeFlicks = number & { readonly __brand: "NonNegativeFlicks" };

/** Strictly positive `int53` Flicks duration (`>= 1`, zero-duration clips forbidden). */
export type DurationFlicks = number & { readonly __brand: "DurationFlicks" };

/** Branded timeline clip identifier. */
export type ClipId = string & { readonly __brand: "ClipId" };

/** Branded timeline track identifier. */
export type TrackId = string & { readonly __brand: "TrackId" };

/** Branded lowercase 64-char hex SHA-256 asset digest. */
export type AssetSha256 = string & { readonly __brand: "AssetSha256" };

/** Branded transaction or bundle identifier. */
export type TransactionId = string & { readonly __brand: "TransactionId" };

/** Branded deterministic placeholder handle returned by `tx.generate()`. */
export type GenerateIntentId = string & { readonly __brand: "GenerateIntentId" };

/** Branded non-negative timeline revision counter. */
export type RevisionNumber = number & { readonly __brand: "RevisionNumber" };

/** Branded non-negative integer credit quantity. */
export type Credits = number & { readonly __brand: "Credits" };

function assertSafeInt53(value: number, label: string): void {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe int53 integer, got ${value}.`);
  }
}

function assertBoundedStringId(value: string, label: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > NON_EMPTY_ID_MAX_LEN) {
    throw new RangeError(`${label} must be a non-empty string (<= ${NON_EMPTY_ID_MAX_LEN} chars).`);
  }
  if (value.trim().length === 0) {
    throw new RangeError(`${label} must not be whitespace-only.`);
  }
  return value;
}

function assertBigIntInInt53(value: bigint, label: string): number {
  if (value < MIN_INT53_BIGINT || value > MAX_INT53_BIGINT) {
    throw new RangeError(`${label} overflowed JS int53 bounds.`);
  }
  return Number(value);
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** Brand a signed `int53` number as `Flicks`. */
export function flicks(value: number): Flicks {
  assertSafeInt53(value, "flicks");
  return normalizeZero(value) as Flicks;
}

/** Brand a non-negative `int53` number (`>= 0`) as `NonNegativeFlicks`. */
export function nonNegativeFlicks(value: number): NonNegativeFlicks {
  assertSafeInt53(value, "nonNegativeFlicks");
  if (value < 0) {
    throw new RangeError(`nonNegativeFlicks must be >= 0, got ${value}.`);
  }
  return normalizeZero(value) as NonNegativeFlicks;
}

/** Brand a strictly positive `int53` number (`>= 1`) as `DurationFlicks`. */
export function durationFlicks(value: number): DurationFlicks {
  assertSafeInt53(value, "durationFlicks");
  if (value < 1) {
    throw new RangeError(`durationFlicks must be >= 1, got ${value}.`);
  }
  return value as DurationFlicks;
}

/**
 * Convert seconds to exact signed `int53` Flicks using `Math.trunc` + fractional `BigInt`
 * rounding to preserve precision on large timestamps (`ADR-0001`).
 */
export function secondsToFlicks(seconds: number): Flicks {
  if (!Number.isFinite(seconds)) {
    throw new RangeError(`seconds must be finite, got ${seconds}.`);
  }
  const wholeSec = Math.trunc(seconds);
  const fractionalSec = seconds - wholeSec;
  const wholeFlicks = BigInt(wholeSec) * FLICKS_PER_SECOND_BIGINT;
  const fractionalFlicks = BigInt(Math.round(fractionalSec * FLICKS_PER_SECOND));
  return normalizeZero(
    assertBigIntInInt53(wholeFlicks + fractionalFlicks, "secondsToFlicks"),
  ) as Flicks;
}

/** Convert signed `int53` Flicks back to floating-point seconds. */
export function flicksToSeconds(value: Flicks): number {
  assertSafeInt53(value, "flicksToSeconds");
  return value / FLICKS_PER_SECOND;
}

/** Convert milliseconds to signed `int53` Flicks using exact `BigInt` integer scaling. */
export function msToFlicks(durationMs: number): Flicks {
  if (!Number.isFinite(durationMs)) {
    throw new RangeError(`durationMs must be finite, got ${durationMs}.`);
  }
  const wholeMs = Math.trunc(durationMs);
  const fracMs = durationMs - wholeMs;
  const whole = BigInt(wholeMs) * FLICKS_PER_MS_BIGINT;
  const frac = BigInt(Math.round(fracMs * (FLICKS_PER_SECOND / 1_000)));
  return normalizeZero(assertBigIntInInt53(whole + frac, "msToFlicks")) as Flicks;
}

/** Convert a frame index at rational frame rate `fpsNum / fpsDen` to signed `int53` Flicks. */
export function frameIndexToFlicks(frameIndex: number, fpsNum: number, fpsDen: number): Flicks {
  assertSafeInt53(frameIndex, "frameIndex");
  assertSafeInt53(fpsNum, "fpsNum");
  assertSafeInt53(fpsDen, "fpsDen");
  if (fpsNum <= 0 || fpsDen <= 0) {
    throw new RangeError(`fpsNum and fpsDen must be positive integers, got ${fpsNum}/${fpsDen}.`);
  }
  const numerator = BigInt(frameIndex) * BigInt(fpsDen) * FLICKS_PER_SECOND_BIGINT;
  const denom = BigInt(fpsNum);
  const sign = numerator < 0n ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const rounded = sign * ((absNum + denom / 2n) / denom);
  return normalizeZero(assertBigIntInInt53(rounded, "frameIndexToFlicks")) as Flicks;
}

/** Overflow-checked addition of two signed `int53` Flicks values. */
export function addFlicks(a: Flicks, b: Flicks): Flicks {
  assertSafeInt53(a, "addFlicks.a");
  assertSafeInt53(b, "addFlicks.b");
  const total = BigInt(a) + BigInt(b);
  return normalizeZero(assertBigIntInInt53(total, "addFlicks")) as Flicks;
}

/** Overflow-checked subtraction `a - b` of two signed `int53` Flicks values. */
export function subFlicks(a: Flicks, b: Flicks): Flicks {
  assertSafeInt53(a, "subFlicks.a");
  assertSafeInt53(b, "subFlicks.b");
  const diff = BigInt(a) - BigInt(b);
  return normalizeZero(assertBigIntInInt53(diff, "subFlicks")) as Flicks;
}

/** Brand a validated clip ID. */
export function clipId(value: string): ClipId {
  return assertBoundedStringId(value, "clipId") as ClipId;
}

/** Brand a validated track ID. */
export function trackId(value: string): TrackId {
  return assertBoundedStringId(value, "trackId") as TrackId;
}

/** Brand a validated lowercase 64-character SHA-256 hex digest. */
export function assetSha256(value: string): AssetSha256 {
  if (typeof value !== "string" || !SHA256_HEX_REGEX.test(value)) {
    throw new RangeError("assetSha256 must be a lowercase 64-character hex string.");
  }
  return value as AssetSha256;
}

/** Brand a validated transaction or bundle ID. */
export function transactionId(value: string): TransactionId {
  return assertBoundedStringId(value, "transactionId") as TransactionId;
}

/** Brand a validated deterministic `GenerateIntent` placeholder handle. */
export function generateIntentId(value: string): GenerateIntentId {
  return assertBoundedStringId(value, "generateIntentId") as GenerateIntentId;
}

/** Brand a non-negative timeline revision counter. */
export function revisionNumber(value: number): RevisionNumber {
  assertSafeInt53(value, "revisionNumber");
  if (value < 0) {
    throw new RangeError(`revisionNumber must be >= 0, got ${value}.`);
  }
  return normalizeZero(value) as RevisionNumber;
}

/** Brand a non-negative integer credit amount. */
export function credits(value: number): Credits {
  assertSafeInt53(value, "credits");
  if (value < 0) {
    throw new RangeError(`credits must be >= 0, got ${value}.`);
  }
  return normalizeZero(value) as Credits;
}
