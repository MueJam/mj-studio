import { customType } from "drizzle-orm/pg-core";

const SIGNED_INT_RE = /^-?\d+$/;
const EVEN_HEX_RE = /^(?:[0-9a-fA-F]{2})*$/;
const MIN_INT53_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_INT53_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function toCanonicalZero(value: number): number {
  return value === 0 ? 0 : value;
}

function parseRawBigInt(raw: string | bigint): bigint {
  if (typeof raw === "bigint") return raw;
  if (!SIGNED_INT_RE.test(raw)) {
    throw new RangeError("Invalid BIGINT decimal string received from database.");
  }
  return BigInt(raw);
}

/**
 * Parses a Postgres `BIGINT` driver value (`string`, `bigint`, or `number`)
 * into an exact JS `int53` number without floating-point rounding.
 */
export function parseBigintToInt53(raw: string | bigint | number): number {
  if (typeof raw === "number") {
    if (!Number.isSafeInteger(raw)) {
      throw new RangeError(`BIGINT number value is not a safe int53 integer: ${raw}.`);
    }
    return toCanonicalZero(raw);
  }
  const asBigInt = parseRawBigInt(raw);
  if (asBigInt < MIN_INT53_BIGINT || asBigInt > MAX_INT53_BIGINT) {
    throw new RangeError(`BIGINT value ${asBigInt.toString()} overflows JS int53 bounds.`);
  }
  return toCanonicalZero(Number(asBigInt));
}

/** Formats a safe JS `int53` number as an exact Postgres `BIGINT` decimal string. */
export function formatInt53ToBigintString(value: number): string {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Cannot write non-int53 value to BIGINT column: ${value}.`);
  }
  const canonical = value === 0 ? 0 : value;
  return String(canonical);
}

/** Encodes raw bytes as a Postgres hex `BYTEA` literal (`\x...`) without Node `Buffer`. */
export function encodeByteaHex(bytes: Uint8Array): string {
  let hex = "\\x";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const byte = bytes[i] ?? 0;
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** Decodes a Postgres `\x...` hex `BYTEA` literal or `Uint8Array` into a fresh `Uint8Array`. */
export function decodeByteaHex(raw: string | Uint8Array): Uint8Array {
  if (raw instanceof Uint8Array) {
    return new Uint8Array(raw);
  }
  if (!raw.startsWith("\\x")) {
    throw new TypeError("Invalid BYTEA literal: expected '\\x' hex prefix.");
  }
  const body = raw.slice(2);
  if (!EVEN_HEX_RE.test(body)) {
    throw new TypeError("Invalid BYTEA literal: expected even-length hexadecimal payload.");
  }
  const out = new Uint8Array(body.length / 2);
  for (let i = 0; i < out.byteLength; i += 1) {
    out[i] = Number.parseInt(body.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Custom Drizzle `BIGINT` column enforcing exact JS `int53` bounds on both read and write
 * (unlike built-in `bigint({ mode: "number" })`, which silently rounds values > 2^53 - 1).
 */
export const safeBigintInt53 = customType<{
  data: number;
  driverData: string | bigint | number;
}>({
  dataType: () => "bigint",
  toDriver: (value) => formatInt53ToBigintString(value),
  fromDriver: (value) => parseBigintToInt53(value),
});

/**
 * Web-standard `BYTEA` column mapping directly to `Uint8Array` (zero Node `Buffer` dependency).
 * `toDriver` emits Postgres `\x...` hex strings so `@neondatabase/serverless` HTTP never
 * JSON-serializes `Uint8Array` into `{"0":...}` objects. On PGlite tests, pass matching
 * `serializers: { 17: (v) => (typeof v === "string" ? v : encodeByteaHex(v)) }`.
 */
export const bytea = customType<{
  data: Uint8Array;
  driverData: string | Uint8Array;
}>({
  dataType: () => "bytea",
  toDriver: (value) => encodeByteaHex(value),
  fromDriver: (value) => decodeByteaHex(value),
});
