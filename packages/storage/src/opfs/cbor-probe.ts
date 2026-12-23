import { StorageError } from "../errors";
import { MAX_CBOR_ENVELOPE_BYTES } from "../types";

const MAX_CBOR_SKIP_DEPTH = 16;
const MAX_CBOR_SCAN_ITEMS = 100_000;
const TWO_POW_32 = 0x1_0000_0000;
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

export interface WalEnvelopeHeader {
  readonly schemaVer: number;
  readonly baseRev: number;
  readonly nextRev: number;
}

interface CborCursor {
  readonly buf: Uint8Array;
  readonly view: DataView;
  pos: number;
  itemsScanned: number;
}

function advanceCborBytes(c: CborCursor, len: number): Uint8Array {
  if (len < 0 || c.pos + len > c.buf.byteLength) {
    throw new StorageError("CORRUPT_WAL_FRAME", "CBOR byte/text string truncated.");
  }
  const slice = c.buf.subarray(c.pos, c.pos + len);
  c.pos += len;
  return slice;
}

function readCborUint64Be(c: CborCursor): number {
  if (c.pos + 8 > c.buf.byteLength) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Truncated CBOR uint64.");
  }
  const hi = c.view.getUint32(c.pos, false);
  const lo = c.view.getUint32(c.pos + 4, false);
  c.pos += 8;
  const val = hi * TWO_POW_32 + lo;
  if (!Number.isSafeInteger(val)) {
    throw new StorageError("CORRUPT_WAL_FRAME", "CBOR uint64 exceeds int53 bounds.");
  }
  return val;
}

function readCborArg(c: CborCursor, ai: number): number {
  if (ai <= 23) return ai;
  if (ai === 24) return advanceCborBytes(c, 1)[0] ?? 0;
  if (ai === 25) {
    const start = c.pos;
    advanceCborBytes(c, 2);
    return c.view.getUint16(start, false);
  }
  if (ai === 26) {
    const start = c.pos;
    advanceCborBytes(c, 4);
    return c.view.getUint32(start, false);
  }
  if (ai === 27) return readCborUint64Be(c);
  throw new StorageError("CORRUPT_WAL_FRAME", `Unsupported CBOR additional info ${ai}.`);
}

function readCborHead(c: CborCursor): { readonly major: number; readonly arg: number } {
  if (c.itemsScanned >= MAX_CBOR_SCAN_ITEMS || c.pos >= c.buf.byteLength) {
    throw new StorageError("CORRUPT_WAL_FRAME", "CBOR header bounds exceeded or truncated.");
  }
  c.itemsScanned += 1;
  const initial = c.buf[c.pos] ?? 0;
  c.pos += 1;
  return { major: initial >>> 5, arg: readCborArg(c, initial & 0x1f) };
}

function skipMajor7(c: CborCursor, ai: number): void {
  if (ai >= 20 && ai <= 23) return;
  if (ai === 25) {
    advanceCborBytes(c, 2);
    return;
  }
  if (ai === 26) {
    advanceCborBytes(c, 4);
    return;
  }
  if (ai === 27) {
    advanceCborBytes(c, 8);
    return;
  }
  throw new StorageError("CORRUPT_WAL_FRAME", `Unsupported CBOR major-7 ai ${ai}.`);
}

function pushSkipContainer(stack: number[], major: number, arg: number): void {
  if (stack.length >= MAX_CBOR_SKIP_DEPTH) {
    throw new StorageError("CORRUPT_WAL_FRAME", "CBOR nesting depth exceeded.");
  }
  const childCount = major === 5 ? arg * 2 : major === 6 ? 1 : arg;
  if (childCount > 0) {
    stack.push(childCount);
  }
}

function readCborArgForSkip(c: CborCursor, ai: number): number {
  if (ai <= 23) return ai;
  if (ai === 24) return advanceCborBytes(c, 1)[0] ?? 0;
  if (ai === 25) {
    const start = c.pos;
    advanceCborBytes(c, 2);
    return c.view.getUint16(start, false);
  }
  if (ai === 26) {
    const start = c.pos;
    advanceCborBytes(c, 4);
    return c.view.getUint32(start, false);
  }
  if (ai === 27) {
    // Allow arbitrary 64-bit integers inside skipped unknown future fields (REQ-DATA-05).
    advanceCborBytes(c, 8);
    return 0;
  }
  throw new StorageError("CORRUPT_WAL_FRAME", `Unsupported CBOR additional info ${ai}.`);
}

function stepSkipOne(c: CborCursor, stack: number[]): void {
  if (c.pos >= c.buf.byteLength || c.itemsScanned >= MAX_CBOR_SCAN_ITEMS) {
    throw new StorageError("CORRUPT_WAL_FRAME", "CBOR skip exceeded bounds.");
  }
  const initial = c.buf[c.pos] ?? 0;
  const major = initial >>> 5;
  const ai = initial & 0x1f;
  if (major === 7) {
    c.itemsScanned += 1;
    c.pos += 1;
    skipMajor7(c, ai);
    return;
  }
  if (major === 0 || major === 1) {
    c.itemsScanned += 1;
    c.pos += 1;
    readCborArgForSkip(c, ai);
    return;
  }
  const { arg } = readCborHead(c);
  if (major === 2 || major === 3) {
    advanceCborBytes(c, arg);
    return;
  }
  if (major >= 4 && major <= 6) {
    pushSkipContainer(stack, major, arg);
  }
}

function skipCborItemIterative(c: CborCursor): void {
  const stack: number[] = [1];
  while (stack.length > 0) {
    const top = (stack[stack.length - 1] ?? 0) - 1;
    if (top <= 0) {
      stack.pop();
    } else {
      stack[stack.length - 1] = top;
    }
    stepSkipOne(c, stack);
  }
}

function readCborUintField(c: CborCursor, fieldName: string): number {
  const { major, arg } = readCborHead(c);
  if (major !== 0) {
    throw new StorageError("CORRUPT_WAL_FRAME", `CBOR field '${fieldName}' must be unsigned int.`);
  }
  return arg;
}

interface HeaderAcc {
  schemaVer: number | undefined;
  baseRev: number | undefined;
  nextRev: number | undefined;
}

function decodeUtf8Key(raw: Uint8Array): string {
  try {
    return TEXT_DECODER.decode(raw);
  } catch (err) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid UTF-8 in CBOR map key.", { cause: err });
  }
}

function readEnvelopeMapEntry(c: CborCursor, acc: HeaderAcc): void {
  const keyHead = readCborHead(c);
  if (keyHead.major !== 3) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL envelope map key must be CBOR text.");
  }
  const key = decodeUtf8Key(advanceCborBytes(c, keyHead.arg));
  if (key === "schema_ver") {
    acc.schemaVer = readCborUintField(c, "schema_ver");
  } else if (key === "base_rev") {
    acc.baseRev = readCborUintField(c, "base_rev");
  } else if (key === "next_rev") {
    acc.nextRev = readCborUintField(c, "next_rev");
  } else {
    skipCborItemIterative(c);
  }
}

/**
 * Probes top-level `schema_ver`, `base_rev`, and `next_rev` from a canonical Rust `WalEnvelope`
 * CBOR map (`envelope.rs`) while preserving all unknown keys untouched (`REQ-DATA-05`).
 */
export function probeWalEnvelopeHeader(envelopeCbor: Uint8Array): WalEnvelopeHeader {
  if (envelopeCbor.byteLength === 0 || envelopeCbor.byteLength > MAX_CBOR_ENVELOPE_BYTES) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL envelope CBOR size out of bounds.");
  }
  const c: CborCursor = {
    buf: envelopeCbor,
    view: new DataView(envelopeCbor.buffer, envelopeCbor.byteOffset, envelopeCbor.byteLength),
    pos: 0,
    itemsScanned: 0,
  };
  const root = readCborHead(c);
  if (root.major !== 5) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL envelope root must be a CBOR map.");
  }
  const acc: HeaderAcc = { schemaVer: undefined, baseRev: undefined, nextRev: undefined };
  for (let i = 0; i < root.arg; i += 1) {
    readEnvelopeMapEntry(c, acc);
  }
  if (c.pos !== envelopeCbor.byteLength) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Trailing bytes after WAL envelope CBOR map.");
  }
  if (acc.schemaVer === undefined || acc.schemaVer < 1) {
    throw new StorageError(
      "UNSUPPORTED_SCHEMA",
      `Invalid WAL schema_ver: ${String(acc.schemaVer)}`,
    );
  }
  if (acc.baseRev === undefined || acc.nextRev === undefined || acc.nextRev < 1) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL envelope missing valid base_rev/next_rev.");
  }
  return { schemaVer: acc.schemaVer, baseRev: acc.baseRev, nextRev: acc.nextRev };
}
