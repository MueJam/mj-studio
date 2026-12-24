import { containsControlCharacter, randomBytes, timingSafeEqualBytes, utf8Encode } from "./crypto";

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SEC = 30;
export const TOTP_SECRET_BYTES = 20;
export const TOTP_DEFAULT_WINDOW = 1;

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_LOOKUP = createBase32Lookup();
const INVALID_BASE32_REMAINDERS = new Set([1, 3, 6]);
const MIN_TOTP_DIGITS = 6;
const MAX_TOTP_DIGITS = 8;
const MAX_TOTP_WINDOW = 5;

export interface TotpSecret {
  readonly raw: Uint8Array;
  readonly base32: string;
}

export interface TotpCodeOptions {
  readonly secret: Uint8Array | string;
  readonly timestampMs?: number;
  readonly periodSec?: number;
  readonly digits?: number;
}

export interface VerifyTotpOptions extends TotpCodeOptions {
  readonly code: string;
  readonly window?: number;
  readonly lastUsedStep?: number | null;
}

export type VerifyTotpResult =
  | { readonly valid: true; readonly matchedStep: number; readonly delta: number }
  | { readonly valid: false; readonly reason: "invalid_format" | "mismatch" | "replayed" };

export interface OtpAuthUriOptions {
  readonly issuer: string;
  readonly accountName: string;
  readonly secretBase32: string;
  readonly digits?: number;
  readonly periodSec?: number;
}

function createBase32Lookup(): Int16Array {
  const lookup = new Int16Array(128).fill(-1);
  for (let index = 0; index < BASE32_ALPHABET.length; index++) {
    lookup[BASE32_ALPHABET.charCodeAt(index)] = index;
  }
  return lookup;
}

/** Encodes raw bytes using RFC 4648 Base32 (uppercase, unpadded). */
export function encodeBase32(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let output = "";
  let buffer = 0;
  let bitsLeft = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bitsLeft += 8;
    while (bitsLeft >= 5) {
      bitsLeft -= 5;
      output += BASE32_ALPHABET[(buffer >>> bitsLeft) & 0x1f] ?? "";
    }
  }
  if (bitsLeft > 0) {
    output += BASE32_ALPHABET[(buffer << (5 - bitsLeft)) & 0x1f] ?? "";
  }
  return output;
}

function decodeBase32Char(code: number): number {
  const value = code < 128 ? (BASE32_LOOKUP[code] ?? -1) : -1;
  if (value < 0) throw new Error("Invalid Base32 character.");
  return value;
}

/** Decodes RFC 4648 Base32 (case-insensitive, optional whitespace and `=` padding). */
export function decodeBase32(input: string): Uint8Array {
  const normalized = input.replace(/\s+/g, "").toUpperCase().replace(/=+$/, "");
  if (normalized.length === 0) return new Uint8Array(0);
  if (INVALID_BASE32_REMAINDERS.has(normalized.length % 8)) {
    throw new Error("Invalid Base32 length.");
  }
  const output = new Uint8Array(Math.floor((normalized.length * 5) / 8));
  let buffer = 0;
  let bitsLeft = 0;
  let outIndex = 0;
  for (let index = 0; index < normalized.length; index++) {
    buffer = (buffer << 5) | decodeBase32Char(normalized.charCodeAt(index));
    bitsLeft += 5;
    if (bitsLeft >= 8) {
      bitsLeft -= 8;
      output[outIndex++] = (buffer >>> bitsLeft) & 0xff;
    }
  }
  if (bitsLeft > 0 && (buffer & ((1 << bitsLeft) - 1)) !== 0) {
    throw new Error("Non-zero trailing bits in Base32 input.");
  }
  return output;
}

/** Generates a fresh cryptographically random TOTP secret (default 20 bytes / 160 bits). */
export function generateTotpSecret(byteLength: number = TOTP_SECRET_BYTES): TotpSecret {
  const raw = randomBytes(byteLength);
  return { raw, base32: encodeBase32(raw) };
}

function resolveSecretBytes(secret: Uint8Array | string): Uint8Array {
  const bytes = typeof secret === "string" ? decodeBase32(secret) : secret;
  if (bytes.byteLength === 0) throw new Error("TOTP secret must not be empty.");
  return bytes;
}

function validateDigits(digits: number): number {
  if (!Number.isInteger(digits) || digits < MIN_TOTP_DIGITS || digits > MAX_TOTP_DIGITS) {
    throw new Error(`TOTP digits must be between ${MIN_TOTP_DIGITS} and ${MAX_TOTP_DIGITS}.`);
  }
  return digits;
}

function validatePeriodSec(periodSec: number): number {
  if (!Number.isInteger(periodSec) || periodSec <= 0) {
    throw new Error("TOTP periodSec must be a positive integer.");
  }
  return periodSec;
}

export function computeTotpStep(timestampMs: number, periodSec: number = TOTP_PERIOD_SEC): number {
  const validPeriod = validatePeriodSec(periodSec);
  if (!Number.isFinite(timestampMs) || timestampMs < 0) {
    throw new Error("TOTP timestampMs must be a non-negative finite number.");
  }
  return Math.floor(timestampMs / 1_000 / validPeriod);
}

/** Computes an RFC 4226 HOTP code using pure WebCrypto HMAC-SHA1. */
export async function generateHotpCode(
  secretBytes: Uint8Array,
  counter: number,
  digits: number = TOTP_DIGITS,
): Promise<string> {
  const validDigits = validateDigits(digits);
  if (!Number.isInteger(counter) || counter < 0) {
    throw new Error("HOTP counter must be a non-negative integer.");
  }
  const counterBytes = new Uint8Array(8);
  new DataView(counterBytes.buffer).setBigUint64(0, BigInt(counter), false);
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes as BufferSource,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counterBytes as BufferSource));
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((mac[offset] ?? 0) & 0x7f) << 24) |
    (((mac[offset + 1] ?? 0) & 0xff) << 16) |
    (((mac[offset + 2] ?? 0) & 0xff) << 8) |
    ((mac[offset + 3] ?? 0) & 0xff);
  return String(binary % 10 ** validDigits).padStart(validDigits, "0");
}

/** Computes an RFC 6238 TOTP code (HMAC-SHA1, 6 digits, 30 s period by default). */
export async function generateTotpCode(options: TotpCodeOptions): Promise<string> {
  const secretBytes = resolveSecretBytes(options.secret);
  const step = computeTotpStep(options.timestampMs ?? Date.now(), options.periodSec);
  return generateHotpCode(secretBytes, step, options.digits ?? TOTP_DIGITS);
}

/**
 * Verifies an RFC 6238 TOTP code with ±window skew tolerance using constant-time
 * byte comparison (`timingSafeEqualBytes`) and optional step replay rejection.
 */
export async function verifyTotpCode(options: VerifyTotpOptions): Promise<VerifyTotpResult> {
  const digits = validateDigits(options.digits ?? TOTP_DIGITS);
  const window = options.window ?? TOTP_DEFAULT_WINDOW;
  if (!Number.isInteger(window) || window < 0 || window > MAX_TOTP_WINDOW) {
    throw new Error(`TOTP window must be between 0 and ${MAX_TOTP_WINDOW}.`);
  }
  if (options.code.length !== digits || !/^\d+$/.test(options.code)) {
    return { valid: false, reason: "invalid_format" };
  }
  const secretBytes = resolveSecretBytes(options.secret);
  const baseStep = computeTotpStep(options.timestampMs ?? Date.now(), options.periodSec);
  const providedBytes = utf8Encode(options.code);
  const match = await scanTotpWindow(secretBytes, baseStep, window, digits, providedBytes);
  if (match === null) return { valid: false, reason: "mismatch" };
  if (
    options.lastUsedStep !== undefined &&
    options.lastUsedStep !== null &&
    match.step <= options.lastUsedStep
  ) {
    return { valid: false, reason: "replayed" };
  }
  return { valid: true, matchedStep: match.step, delta: match.delta };
}

async function scanTotpWindow(
  secretBytes: Uint8Array,
  baseStep: number,
  window: number,
  digits: number,
  providedBytes: Uint8Array,
): Promise<{ readonly step: number; readonly delta: number } | null> {
  let matched: { readonly step: number; readonly delta: number } | null = null;
  for (let delta = -window; delta <= window; delta++) {
    const step = baseStep + delta;
    if (step < 0) continue;
    const candidate = await generateHotpCode(secretBytes, step, digits);
    if (timingSafeEqualBytes(utf8Encode(candidate), providedBytes) && matched === null) {
      matched = { step, delta };
    }
  }
  return matched;
}

/** Builds a standard `otpauth://totp/...` provisioning URI for authenticator apps. */
export function buildOtpAuthUri(options: OtpAuthUriOptions): string {
  const issuer = options.issuer.trim();
  const accountName = options.accountName.trim();
  const digits = validateDigits(options.digits ?? TOTP_DIGITS);
  const periodSec = validatePeriodSec(options.periodSec ?? TOTP_PERIOD_SEC);
  if (issuer.length === 0 || issuer.includes(":") || containsControlCharacter(issuer)) {
    throw new Error("TOTP issuer must be a non-empty string without colons or control chars.");
  }
  if (accountName.length === 0 || containsControlCharacter(accountName)) {
    throw new Error("TOTP accountName must be a non-empty string without control chars.");
  }
  const canonicalSecret = encodeBase32(decodeBase32(options.secretBase32));
  if (canonicalSecret.length === 0) throw new Error("TOTP secretBase32 must not be empty.");
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}`;
  const query = [
    `secret=${encodeURIComponent(canonicalSecret)}`,
    `issuer=${encodeURIComponent(issuer)}`,
    "algorithm=SHA1",
    `digits=${digits}`,
    `period=${periodSec}`,
  ].join("&");
  return `otpauth://totp/${label}?${query}`;
}
