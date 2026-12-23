const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BASE64URL_LOOKUP = createBase64UrlLookup();
const BASE64_LOOKUP = createBase64Lookup();
const AES_GCM_IV_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;
const AES_256_KEY_BYTES = 32;
const HMAC_SHA256_BYTES = 32;
const MAX_RANDOM_BYTES = 65_536;

export type CryptoErrorCode =
  | "invalid_encoding"
  | "invalid_key"
  | "invalid_format"
  | "unsupported_version"
  | "invalid_iv"
  | "invalid_tag"
  | "decrypt_failed";

export class CryptoFormatError extends Error {
  readonly code: CryptoErrorCode;

  constructor(code: CryptoErrorCode, message: string) {
    super(message);
    this.name = "CryptoFormatError";
    this.code = code;
  }
}

export interface AesGcmVault {
  encrypt(plaintext: string, aad: string): Promise<string>;
  decrypt(envelope: string, aad: string): Promise<string>;
}

function createBase64UrlLookup(): Int16Array {
  const lookup = new Int16Array(128).fill(-1);
  for (let index = 0; index < BASE64URL_ALPHABET.length; index++) {
    lookup[BASE64URL_ALPHABET.charCodeAt(index)] = index;
  }
  return lookup;
}

function createBase64Lookup(): Int16Array {
  const lookup = new Int16Array(128).fill(-1);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let index = 0; index < alphabet.length; index++) {
    lookup[alphabet.charCodeAt(index)] = index;
  }
  return lookup;
}

export function utf8Encode(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

export function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function containsControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index] ?? 0;
    const b1 = bytes[index + 1];
    const b2 = bytes[index + 2];
    output += BASE64URL_ALPHABET[b0 >> 2];
    output += BASE64URL_ALPHABET[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 !== undefined) output += BASE64URL_ALPHABET[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    if (b2 !== undefined) output += BASE64URL_ALPHABET[b2 & 0x3f];
  }
  return output;
}

export function decodeBase64UrlStrict(input: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(input) || input.length % 4 === 1) {
    throw new CryptoFormatError("invalid_encoding", "Value is not canonical base64url.");
  }
  const outputLength = Math.floor((input.length * 6) / 8);
  const output = new Uint8Array(outputLength);
  let accumulator = 0;
  let bitCount = 0;
  let outputIndex = 0;
  for (let index = 0; index < input.length; index++) {
    const value = BASE64URL_LOOKUP[input.charCodeAt(index)] ?? -1;
    if (value < 0) throw new CryptoFormatError("invalid_encoding", "Invalid base64url character.");
    accumulator = (accumulator << 6) | value;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      output[outputIndex++] = (accumulator >> bitCount) & 0xff;
      accumulator &= (1 << bitCount) - 1;
    }
  }
  if (encodeBase64Url(output) !== input) {
    throw new CryptoFormatError("invalid_encoding", "Base64url value is not canonical.");
  }
  return output;
}

export function parseAes256KeyBase64(raw: string, variableName = "key"): Uint8Array {
  if (raw.length === 0 || /\s/.test(raw)) {
    throw new CryptoFormatError("invalid_key", `${variableName} must be a 32-byte base64 key.`);
  }
  const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + "=".repeat(paddingLength);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(padded)) {
    throw new CryptoFormatError(
      "invalid_key",
      `${variableName} contains invalid base64 characters.`,
    );
  }
  const bytes = decodeStandardBase64(padded);
  if (bytes.length !== AES_256_KEY_BYTES) {
    throw new CryptoFormatError("invalid_key", `${variableName} must decode to exactly 32 bytes.`);
  }
  if (encodeStandardBase64(bytes) !== padded) {
    throw new CryptoFormatError("invalid_key", `${variableName} is not canonical base64.`);
  }
  return bytes;
}

function decodeStandardBase64(padded: string): Uint8Array {
  const unpadded = padded.replace(/=+$/, "");
  const outputLength = Math.floor((unpadded.length * 6) / 8);
  const output = new Uint8Array(outputLength);
  let accumulator = 0;
  let bitCount = 0;
  let outputIndex = 0;
  for (let index = 0; index < unpadded.length; index++) {
    const value = BASE64_LOOKUP[unpadded.charCodeAt(index)] ?? -1;
    if (value < 0) throw new CryptoFormatError("invalid_key", "Invalid base64 character.");
    accumulator = (accumulator << 6) | value;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      output[outputIndex++] = (accumulator >> bitCount) & 0xff;
      accumulator &= (1 << bitCount) - 1;
    }
  }
  return output;
}

function encodeStandardBase64(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index] ?? 0;
    const b1 = bytes[index + 1];
    const b2 = bytes[index + 2];
    output += alphabet[b0 >> 2];
    output += alphabet[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];
    output += b1 === undefined ? "=" : alphabet[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    output += b2 === undefined ? "=" : alphabet[b2 & 0x3f];
  }
  return output;
}

export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length <= 0 || length > MAX_RANDOM_BYTES) {
    throw new CryptoFormatError("invalid_format", "Random byte length is out of bounds.");
  }
  return crypto.getRandomValues(new Uint8Array(length));
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

export function randomBase64Url(byteLength: number): string {
  return encodeBase64Url(randomBytes(byteLength));
}

export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index++) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

export async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof input === "string" ? utf8Encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return new Uint8Array(digest);
}

export async function sha256Base64Url(input: string | Uint8Array): Promise<string> {
  return encodeBase64Url(await sha256Bytes(input));
}

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const digest = await sha256Bytes(input);
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyHmacSha256(
  secret: string,
  payload: string,
  signature: string,
  encoding: "hex" | "base64url",
): Promise<boolean> {
  const signatureBytes = decodeHmacSignature(signature, encoding);
  if (signatureBytes === null) return false;
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      utf8Encode(secret) as BufferSource,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "HMAC",
      key,
      signatureBytes as BufferSource,
      utf8Encode(payload) as BufferSource,
    );
  } catch {
    return false;
  }
}

function decodeHmacSignature(signature: string, encoding: "hex" | "base64url"): Uint8Array | null {
  if (encoding === "hex") {
    if (!/^[0-9a-fA-F]+$/.test(signature) || signature.length % 2 !== 0) return null;
    const bytes = new Uint8Array(signature.length / 2);
    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = Number.parseInt(signature.slice(index * 2, index * 2 + 2), 16);
    }
    return bytes.length === HMAC_SHA256_BYTES ? bytes : null;
  }
  try {
    const bytes = decodeBase64UrlStrict(signature);
    return bytes.length === HMAC_SHA256_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

export async function createAesGcmVault(keyBytes: Uint8Array): Promise<AesGcmVault> {
  if (keyBytes.length !== AES_256_KEY_BYTES) {
    throw new CryptoFormatError("invalid_key", "AES-256-GCM requires a 32-byte key.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes as BufferSource,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return {
    encrypt: (plaintext, aad) => encryptAesGcmV1(key, plaintext, aad),
    decrypt: (envelope, aad) => decryptAesGcmV1(key, envelope, aad),
  };
}

async function encryptAesGcmV1(key: CryptoKey, plaintext: string, aad: string): Promise<string> {
  const iv = randomBytes(AES_GCM_IV_BYTES);
  const params = buildAesGcmParams(iv, aad);
  const combined = new Uint8Array(
    await crypto.subtle.encrypt(params, key, utf8Encode(plaintext) as BufferSource),
  );
  const tag = combined.slice(combined.length - AES_GCM_TAG_BYTES);
  const ciphertext = combined.slice(0, combined.length - AES_GCM_TAG_BYTES);
  return `v1:${encodeBase64Url(iv)}:${encodeBase64Url(tag)}:${encodeBase64Url(ciphertext)}`;
}

async function decryptAesGcmV1(key: CryptoKey, envelope: string, aad: string): Promise<string> {
  const parts = parseV1Envelope(envelope);
  const combined = new Uint8Array(parts.ciphertext.length + parts.tag.length);
  combined.set(parts.ciphertext, 0);
  combined.set(parts.tag, parts.ciphertext.length);
  let plaintext: ArrayBuffer;
  try {
    plaintext = await crypto.subtle.decrypt(
      buildAesGcmParams(parts.iv, aad),
      key,
      combined as BufferSource,
    );
  } catch {
    throw new CryptoFormatError("decrypt_failed", "Authenticated decryption failed.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(plaintext);
  } catch {
    throw new CryptoFormatError("decrypt_failed", "Decrypted payload is not valid UTF-8.");
  }
}

function buildAesGcmParams(iv: Uint8Array, aad: string): AesGcmParams {
  const params: AesGcmParams = { name: "AES-GCM", iv: iv as BufferSource, tagLength: 128 };
  if (aad.length > 0) params.additionalData = utf8Encode(aad) as BufferSource;
  return params;
}

function parseV1Envelope(envelope: string): {
  iv: Uint8Array;
  tag: Uint8Array;
  ciphertext: Uint8Array;
} {
  const segments = envelope.split(":");
  if (segments.length !== 4) {
    throw new CryptoFormatError(
      "invalid_format",
      "Encrypted token must have four colon-separated segments.",
    );
  }
  const [version, ivSegment, tagSegment, ciphertextSegment] = segments;
  if (version !== "v1") {
    throw new CryptoFormatError("unsupported_version", "Encrypted token version is not supported.");
  }
  const iv = decodeBase64UrlStrict(ivSegment ?? "");
  const tag = decodeBase64UrlStrict(tagSegment ?? "");
  const ciphertext = decodeBase64UrlStrict(ciphertextSegment ?? "");
  if (iv.length !== AES_GCM_IV_BYTES) {
    throw new CryptoFormatError("invalid_iv", "AES-256-GCM IV must be exactly 12 bytes.");
  }
  if (tag.length !== AES_GCM_TAG_BYTES) {
    throw new CryptoFormatError("invalid_tag", "AES-256-GCM tag must be exactly 16 bytes.");
  }
  return { iv, tag, ciphertext };
}
