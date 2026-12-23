import { timingSafeEqualBytes, utf8Encode } from "../../auth/crypto";
import { STRIPE_WEBHOOK_TOLERANCE_SEC } from "./catalog";

const MAX_SIGNATURE_HEADER_LENGTH = 2_048;
const MAX_V1_CANDIDATES = 8;
const STRIPE_V1_HEX_PATTERN = /^[0-9a-f]{64}$/i;
const STRIPE_TIMESTAMP_PATTERN = /^\d{1,12}$/;

interface ParsedStripeSignature {
  readonly timestampSec: number;
  readonly signatures: readonly Uint8Array[];
}

export interface VerifyStripeSignatureParams {
  readonly rawBody: Uint8Array;
  readonly header: string | undefined;
  readonly secret: string;
  readonly nowSec: number;
  readonly toleranceSec?: number;
}

export async function verifyStripeWebhookSignature(
  params: VerifyStripeSignatureParams,
): Promise<boolean> {
  const toleranceSec = params.toleranceSec ?? STRIPE_WEBHOOK_TOLERANCE_SEC;
  if (
    params.secret.length === 0 ||
    !Number.isFinite(params.nowSec) ||
    !Number.isFinite(toleranceSec) ||
    toleranceSec < 0
  ) {
    return false;
  }
  const parsed = parseStripeSignatureHeader(params.header);
  if (parsed === null) return false;
  if (Math.abs(Math.floor(params.nowSec) - parsed.timestampSec) > toleranceSec) return false;
  const signedBytes = joinSignedPayload(parsed.timestampSec, params.rawBody);
  const expected = await computeHmacSha256(params.secret, signedBytes);
  for (const candidate of parsed.signatures) {
    if (timingSafeEqualBytes(expected, candidate)) return true;
  }
  return false;
}

interface SignatureParseState {
  timestampSec: number | null;
  readonly signatures: Uint8Array[];
}

function parseStripeSignatureHeader(header: string | undefined): ParsedStripeSignature | null {
  if (header === undefined) return null;
  const trimmed = header.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SIGNATURE_HEADER_LENGTH) return null;
  const state: SignatureParseState = { timestampSec: null, signatures: [] };
  for (const segment of trimmed.split(",")) {
    if (!consumeSignatureSegment(segment, state)) return null;
  }
  if (state.timestampSec === null || state.signatures.length === 0) return null;
  return { timestampSec: state.timestampSec, signatures: state.signatures };
}

function consumeSignatureSegment(segment: string, state: SignatureParseState): boolean {
  const pair = parseSignaturePair(segment);
  if (pair === null) return false;
  if (pair.key === "t") return setSignatureTimestamp(state, pair.value);
  if (pair.key === "v1") return addSignatureCandidate(state, pair.value);
  return true;
}

function parseSignaturePair(segment: string): { key: string; value: string } | null {
  const pair = segment.trim();
  const separatorIndex = pair.indexOf("=");
  if (separatorIndex <= 0) return null;
  const key = pair.slice(0, separatorIndex).trim();
  const value = pair.slice(separatorIndex + 1).trim();
  return key.length === 0 ? null : { key, value };
}

function setSignatureTimestamp(state: SignatureParseState, value: string): boolean {
  if (state.timestampSec !== null || !STRIPE_TIMESTAMP_PATTERN.test(value)) return false;
  const parsedTimestamp = Number(value);
  if (!Number.isSafeInteger(parsedTimestamp)) return false;
  state.timestampSec = parsedTimestamp;
  return true;
}

function addSignatureCandidate(state: SignatureParseState, value: string): boolean {
  if (state.signatures.length >= MAX_V1_CANDIDATES) return false;
  const decoded = decodeStripeHex(value);
  if (decoded === null) return false;
  state.signatures.push(decoded);
  return true;
}

function decodeStripeHex(value: string): Uint8Array | null {
  if (!STRIPE_V1_HEX_PATTERN.test(value)) return null;
  const output = new Uint8Array(value.length / 2);
  for (let index = 0; index < output.length; index++) {
    output[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

function joinSignedPayload(timestampSec: number, rawBody: Uint8Array): Uint8Array {
  const prefix = utf8Encode(`${timestampSec}.`);
  const output = new Uint8Array(prefix.length + rawBody.length);
  output.set(prefix, 0);
  output.set(rawBody, prefix.length);
  return output;
}

async function computeHmacSha256(secret: string, payload: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, payload as BufferSource);
  return new Uint8Array(digest);
}
