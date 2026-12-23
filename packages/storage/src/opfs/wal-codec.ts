import { StorageError } from "../errors";
import { MAX_CBOR_ENVELOPE_BYTES, MAX_WAL_FRAMES_PER_OPEN } from "../types";
import { computeCrc32 } from "./crc32";

export { probeWalEnvelopeHeader, type WalEnvelopeHeader } from "./cbor-probe";

export const WAL_MAGIC_BYTES = new Uint8Array([0x4d, 0x4a, 0x57, 0x4c]); // "MJWL"
export const SNAPSHOT_MAGIC_BYTES = new Uint8Array([0x4d, 0x4a, 0x53, 0x4e]); // "MJSN"
export const WAL_FORMAT_VERSION = 1;
export const WAL_HEADER_BYTES = 8;
export const WAL_FRAME_OVERHEAD_BYTES = 16; // len:u32 + crc32:u32 + nextRevLo:u32 + nextRevHi:u32
export const SNAPSHOT_HEADER_BYTES = 56; // magic:4 + ver:2 + flags:2 + len:4 + crc:4 + revLo:4 + revHi:4 + docHash:32

const TWO_POW_32 = 0x1_0000_0000;

export interface WalFrameRecord {
  readonly nextRev: number;
  readonly envelopeCbor: Uint8Array;
}

export interface WalScanResult {
  readonly frames: readonly WalFrameRecord[];
  readonly validLengthBytes: number;
  readonly truncatedTailBytes: number;
}

export interface SnapshotRecord {
  readonly baseRev: number;
  readonly docHashBytes: Uint8Array;
  readonly snapshotCbor: Uint8Array;
}

function writeSafeUint64Le(view: DataView, offsetBytes: number, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new StorageError("CORRUPT_WAL_FRAME", `Invalid non-negative int53 revision: ${value}`);
  }
  const hi = Math.floor(value / TWO_POW_32);
  const lo = value - hi * TWO_POW_32;
  view.setUint32(offsetBytes, lo, true);
  view.setUint32(offsetBytes + 4, hi, true);
}

function readSafeUint64Le(view: DataView, offsetBytes: number): number {
  const lo = view.getUint32(offsetBytes, true);
  const hi = view.getUint32(offsetBytes + 4, true);
  const combined = hi * TWO_POW_32 + lo;
  if (!Number.isSafeInteger(combined)) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL revision exceeds int53 bounds.");
  }
  return combined;
}

function matchesMagic(bytes: Uint8Array, expected: Uint8Array): boolean {
  if (bytes.byteLength < expected.byteLength) {
    return false;
  }
  for (let i = 0; i < expected.byteLength; i += 1) {
    if (bytes[i] !== expected[i]) {
      return false;
    }
  }
  return true;
}

/** Creates the 8-byte `MJWL` header for a brand-new `strata.wal` file. */
export function encodeWalHeader(): Uint8Array {
  const out = new Uint8Array(WAL_HEADER_BYTES);
  out.set(WAL_MAGIC_BYTES, 0);
  const view = new DataView(out.buffer);
  view.setUint16(4, WAL_FORMAT_VERSION, true);
  view.setUint16(6, 0, true);
  return out;
}

/** Validates the 8-byte `MJWL` header; throws `CORRUPT_WAL_FRAME` if truncated or unrecognized. */
export function validateWalHeader(bytes: Uint8Array): void {
  if (bytes.byteLength < WAL_HEADER_BYTES || !matchesMagic(bytes, WAL_MAGIC_BYTES)) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid or truncated MJWL WAL header.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== WAL_FORMAT_VERSION) {
    throw new StorageError("UNSUPPORTED_SCHEMA", `Unsupported WAL format version ${version}.`);
  }
}

/** Encodes a single framed WAL record (`[len:u32, crc32:u32, nextRevLo:u32, nextRevHi:u32, cbor]`). */
export function encodeWalFrame(envelopeCbor: Uint8Array, nextRev: number): Uint8Array {
  if (envelopeCbor.byteLength === 0 || envelopeCbor.byteLength > MAX_CBOR_ENVELOPE_BYTES) {
    throw new StorageError("CORRUPT_WAL_FRAME", "WAL frame payload size out of bounds.");
  }
  const out = new Uint8Array(WAL_FRAME_OVERHEAD_BYTES + envelopeCbor.byteLength);
  const view = new DataView(out.buffer);
  view.setUint32(0, envelopeCbor.byteLength, true);
  writeSafeUint64Le(view, 8, nextRev);
  out.set(envelopeCbor, WAL_FRAME_OVERHEAD_BYTES);
  // Cover both the 8-byte nextRev header and envelopeCbor so header bit flips are detected.
  view.setUint32(4, computeCrc32(out.subarray(8)), true);
  return out;
}

/** Scans raw `strata.wal` bytes from offset 8; truncates cleanly at the first corrupt tail frame. */
export function scanWalBuffer(rawBytes: Uint8Array): WalScanResult {
  validateWalHeader(rawBytes);
  const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  const frames: WalFrameRecord[] = [];
  let offsetBytes = WAL_HEADER_BYTES;

  while (offsetBytes < rawBytes.byteLength) {
    if (frames.length >= MAX_WAL_FRAMES_PER_OPEN) {
      throw new StorageError("CORRUPT_WAL_FRAME", "WAL exceeded MAX_WAL_FRAMES_PER_OPEN.");
    }
    const parsed = tryReadSingleFrame(rawBytes, view, offsetBytes);
    if (parsed === null) {
      break;
    }
    frames.push(parsed.record);
    offsetBytes = parsed.nextOffsetBytes;
  }

  return {
    frames,
    validLengthBytes: offsetBytes,
    truncatedTailBytes: rawBytes.byteLength - offsetBytes,
  };
}

function tryReadSingleFrame(
  rawBytes: Uint8Array,
  view: DataView,
  offsetBytes: number,
): { readonly record: WalFrameRecord; readonly nextOffsetBytes: number } | null {
  if (offsetBytes + WAL_FRAME_OVERHEAD_BYTES > rawBytes.byteLength) {
    return null;
  }
  const payloadLenBytes = view.getUint32(offsetBytes, true);
  if (payloadLenBytes === 0 || payloadLenBytes > MAX_CBOR_ENVELOPE_BYTES) {
    return null;
  }
  const payloadStart = offsetBytes + WAL_FRAME_OVERHEAD_BYTES;
  const payloadEnd = payloadStart + payloadLenBytes;
  if (payloadEnd > rawBytes.byteLength) {
    return null;
  }
  const expectedCrc = view.getUint32(offsetBytes + 4, true);
  const crcRegion = rawBytes.subarray(offsetBytes + 8, payloadEnd);
  if (computeCrc32(crcRegion) !== expectedCrc) {
    return null;
  }
  const lo = view.getUint32(offsetBytes + 8, true);
  const hi = view.getUint32(offsetBytes + 12, true);
  const nextRev = hi * TWO_POW_32 + lo;
  if (!Number.isSafeInteger(nextRev)) {
    return null;
  }
  const payload = rawBytes.subarray(payloadStart, payloadEnd);
  return {
    record: { nextRev, envelopeCbor: payload.slice() },
    nextOffsetBytes: payloadEnd,
  };
}

/** Validates and decodes a 64-character lowercase/uppercase hex BLAKE3 digest into 32 bytes. */
export function hexToBytes32(hex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/i.test(hex)) {
    throw new StorageError("CORRUPT_WAL_FRAME", `Invalid 64-hex docHash '${hex}'.`);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Encodes a CRC-protected `MJSN` snapshot file (`snapshot.bin` or `synced-snapshot.bin`). */
export function encodeSnapshotRecord(record: SnapshotRecord): Uint8Array {
  if (record.docHashBytes.byteLength !== 32) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Snapshot docHashBytes must be 32 bytes.");
  }
  if (
    record.snapshotCbor.byteLength === 0 ||
    record.snapshotCbor.byteLength > MAX_CBOR_ENVELOPE_BYTES
  ) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Snapshot CBOR size out of bounds.");
  }
  const out = new Uint8Array(SNAPSHOT_HEADER_BYTES + record.snapshotCbor.byteLength);
  out.set(SNAPSHOT_MAGIC_BYTES, 0);
  const view = new DataView(out.buffer);
  view.setUint16(4, WAL_FORMAT_VERSION, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, record.snapshotCbor.byteLength, true);
  writeSafeUint64Le(view, 16, record.baseRev);
  out.set(record.docHashBytes, 24);
  out.set(record.snapshotCbor, SNAPSHOT_HEADER_BYTES);
  // Cover baseRev [16..24), docHashBytes [24..56), and snapshotCbor [56..end).
  view.setUint32(12, computeCrc32(out.subarray(16)), true);
  return out;
}

/** Decodes and CRC-verifies an `MJSN` snapshot file. */
export function decodeSnapshotRecord(rawBytes: Uint8Array): SnapshotRecord {
  if (
    rawBytes.byteLength < SNAPSHOT_HEADER_BYTES ||
    !matchesMagic(rawBytes, SNAPSHOT_MAGIC_BYTES)
  ) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid or truncated MJSN snapshot header.");
  }
  const view = new DataView(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength);
  if (view.getUint16(4, true) !== WAL_FORMAT_VERSION) {
    throw new StorageError("UNSUPPORTED_SCHEMA", "Unsupported snapshot format version.");
  }
  const payloadLenBytes = view.getUint32(8, true);
  const expectedCrc = view.getUint32(12, true);
  if (
    payloadLenBytes === 0 ||
    payloadLenBytes > MAX_CBOR_ENVELOPE_BYTES ||
    SNAPSHOT_HEADER_BYTES + payloadLenBytes !== rawBytes.byteLength
  ) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Snapshot payload length mismatch.");
  }
  if (computeCrc32(rawBytes.subarray(16)) !== expectedCrc) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Snapshot CRC-32 checksum mismatch.");
  }
  const snapshotCbor = rawBytes.subarray(SNAPSHOT_HEADER_BYTES).slice();
  return {
    baseRev: readSafeUint64Le(view, 16),
    docHashBytes: rawBytes.subarray(24, 56).slice(),
    snapshotCbor,
  };
}
