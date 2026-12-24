import { timingSafeEqualBytes, utf8Encode } from "../../auth/crypto";

const PAYMOB_HMAC_HEX_PATTERN = /^[0-9a-f]{128}$/i;

/**
 * Exact 20-field Paymob transaction callback HMAC-SHA512 concatenation order.
 * Note Paymob's spelling: `error_occured` (single `r`).
 */
export const PAYMOB_HMAC_FIELD_ORDER = [
  "amount_cents",
  "created_at",
  "currency",
  "error_occured",
  "has_parent_transaction",
  "id",
  "integration_id",
  "is_3d_secure",
  "is_auth",
  "is_capture",
  "is_refunded",
  "is_standalone_payment",
  "is_voided",
  "order.id",
  "owner",
  "pending",
  "source_data.pan",
  "source_data.sub_type",
  "source_data.type",
  "success",
] as const;

export interface VerifyPaymobHmacParams {
  readonly obj: Readonly<Record<string, unknown>>;
  readonly hmacHex: string | undefined;
  readonly secret: string;
}

function readNestedField(obj: Readonly<Record<string, unknown>>, path: string): unknown {
  const dot = path.indexOf(".");
  if (dot < 0) return obj[path];
  const parent = obj[path.slice(0, dot)];
  if (typeof parent !== "object" || parent === null) return undefined;
  return (parent as Readonly<Record<string, unknown>>)[path.slice(dot + 1)];
}

/**
 * Builds the canonical Paymob HMAC preimage string without logging any field values
 * (contains `source_data.pan` and order metadata — never log the return value).
 */
export function buildPaymobHmacPreimage(obj: Readonly<Record<string, unknown>>): string {
  const parts: string[] = [];
  for (const field of PAYMOB_HMAC_FIELD_ORDER) {
    const val = readNestedField(obj, field);
    parts.push(val === undefined || val === null ? "" : String(val));
  }
  return parts.join("");
}

function decodeHex512(value: string): Uint8Array | null {
  if (!PAYMOB_HMAC_HEX_PATTERN.test(value)) return null;
  const output = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    output[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return output;
}

async function computeHmacSha512(secret: string, preimage: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, utf8Encode(preimage) as BufferSource);
  return new Uint8Array(digest);
}

/** Pure WebCrypto HMAC-SHA512 verifier with constant-time comparison (`ADR-0011`). */
export async function verifyPaymobHmacSignature(params: VerifyPaymobHmacParams): Promise<boolean> {
  if (params.secret.length === 0 || params.hmacHex === undefined) return false;
  const candidate = decodeHex512(params.hmacHex.trim());
  if (candidate === null) return false;
  const preimage = buildPaymobHmacPreimage(params.obj);
  const expected = await computeHmacSha512(params.secret, preimage);
  return timingSafeEqualBytes(expected, candidate);
}
