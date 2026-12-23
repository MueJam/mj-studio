import { z } from "zod";
import { isStorageError, StorageError } from "../errors";
import type { LocalPendingTx } from "../sync/rebase-types";
import type { ProjectId } from "../types";
import { LocalPendingTxSchema } from "../worker/protocol-schemas";
import { type IOpfsDirectoryHandle, type IOpfsRoot, promoteOpfsFile } from "./ports";
import { probeWalEnvelopeHeader } from "./wal-codec";

const PROJECTS_ROOT_DIR = "projects";
const PENDING_TXS_FILE = "pending-txs.json";
const PENDING_TXS_TMP = "pending-txs.tmp";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const SerializedPendingTxSchema = z.object({
  tx: LocalPendingTxSchema.shape.tx,
  envelopeCborBase64: z.string().min(1),
  preTxClipStartFlicks: LocalPendingTxSchema.shape.preTxClipStartFlicks,
});

const PendingTxFileSchema = z.object({
  schemaVer: z.literal(1),
  entries: z.array(SerializedPendingTxSchema).max(4_096),
});

function encodeBase64Triplet(bytes: Uint8Array, i: number): string {
  const b0 = bytes[i] ?? 0;
  const b1 = bytes[i + 1] ?? 0;
  const b2 = bytes[i + 2] ?? 0;
  const rem = bytes.byteLength - i;
  const c0 = BASE64_ALPHABET[b0 >> 2] ?? "";
  const c1 = BASE64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)] ?? "";
  const c2 = rem > 1 ? (BASE64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] ?? "") : "=";
  const c3 = rem > 2 ? (BASE64_ALPHABET[b2 & 63] ?? "") : "=";
  return `${c0}${c1}${c2}${c3}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += 3) {
    parts.push(encodeBase64Triplet(bytes, i));
  }
  return parts.join("");
}

function decodeBase64Char(code: number): number {
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 71;
  if (code >= 48 && code <= 57) return code + 4;
  if (code === 43) return 62;
  if (code === 47) return 63;
  throw new StorageError("CORRUPT_WAL_FRAME", "Invalid base64 character in pending-txs.json.");
}

function decodeBase64Quad(b64: string, i: number, out: Uint8Array, outIdx: number): number {
  const c0 = decodeBase64Char(b64.charCodeAt(i));
  const c1 = decodeBase64Char(b64.charCodeAt(i + 1));
  const isPad2 = b64[i + 2] === "=";
  const isPad3 = b64[i + 3] === "=";
  const c2 = isPad2 ? 0 : decodeBase64Char(b64.charCodeAt(i + 2));
  const c3 = isPad3 ? 0 : decodeBase64Char(b64.charCodeAt(i + 3));
  const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
  let nextIdx = outIdx;
  if (nextIdx < out.byteLength) out[nextIdx++] = (triple >> 16) & 0xff;
  if (!isPad2 && nextIdx < out.byteLength) out[nextIdx++] = (triple >> 8) & 0xff;
  if (!isPad3 && nextIdx < out.byteLength) out[nextIdx++] = triple & 0xff;
  return nextIdx;
}

function base64ToBytes(b64: string): Uint8Array {
  if (b64.length === 0 || b64.length % 4 !== 0) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid base64 length in pending-txs.json.");
  }
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  const out = new Uint8Array((b64.length / 4) * 3 - pad);
  let outIdx = 0;
  for (let i = 0; i < b64.length; i += 4) {
    outIdx = decodeBase64Quad(b64, i, out, outIdx);
  }
  return out;
}

function parsePendingFile(rawText: string): LocalPendingTx[] {
  const parsed = PendingTxFileSchema.safeParse(JSON.parse(rawText));
  if (!parsed.success) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid pending-txs.json schema.");
  }
  return parsed.data.entries.map((entry) => {
    const envelopeCbor = base64ToBytes(entry.envelopeCborBase64);
    const hydrated = LocalPendingTxSchema.safeParse({
      tx: entry.tx,
      envelopeCbor,
      preTxClipStartFlicks: entry.preTxClipStartFlicks,
    });
    if (!hydrated.success) {
      throw new StorageError("CORRUPT_WAL_FRAME", "Invalid hydrated LocalPendingTx entry.");
    }
    return hydrated.data as unknown as LocalPendingTx;
  });
}

async function readOptionalText(dir: IOpfsDirectoryHandle, name: string): Promise<string | null> {
  try {
    const handle = await dir.getFileHandle(name, { create: false });
    const file = await handle.getFile();
    return TEXT_DECODER.decode(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) return null;
    throw err;
  }
}

async function removeIfExists(dir: IOpfsDirectoryHandle, name: string): Promise<void> {
  try {
    await dir.removeEntry(name);
  } catch (err) {
    if (!isStorageError(err, "BLOB_NOT_FOUND")) throw err;
  }
}

async function writeAtomicPendingFile(
  projectDir: IOpfsDirectoryHandle,
  entries: readonly LocalPendingTx[],
): Promise<void> {
  const serialized = {
    schemaVer: 1 as const,
    entries: entries.map((e) => ({
      tx: e.tx,
      envelopeCborBase64: bytesToBase64(e.envelopeCbor),
      preTxClipStartFlicks: e.preTxClipStartFlicks,
    })),
  };
  const bytes = TEXT_ENCODER.encode(JSON.stringify(serialized));
  const tmpFile = await projectDir.getFileHandle(PENDING_TXS_TMP, { create: true });
  const handle = await tmpFile.createSyncAccessHandle();
  try {
    handle.truncate(0);
    handle.write(bytes, { at: 0 });
    handle.flush();
  } finally {
    handle.close();
  }
  await promoteOpfsFile(projectDir, PENDING_TXS_TMP, PENDING_TXS_FILE);
}

/**
 * Crash-safe OPFS persistence for offline `LocalPendingTx` records (`REQ-DATA-04`),
 * ensuring pending offline transactions survive tab reloads until cloud CAS sync commits.
 */
export class PendingTxStore {
  private readonly projectDir: IOpfsDirectoryHandle;
  private entries: LocalPendingTx[];

  private constructor(projectDir: IOpfsDirectoryHandle, entries: LocalPendingTx[]) {
    this.projectDir = projectDir;
    this.entries = entries;
  }

  static async load(root: IOpfsRoot, projectId: ProjectId): Promise<PendingTxStore> {
    const projectsDir = await root.getDirectoryHandle(PROJECTS_ROOT_DIR, { create: true });
    const projectDir = await projectsDir.getDirectoryHandle(projectId, { create: true });
    const mainText = await readOptionalText(projectDir, PENDING_TXS_FILE);
    if (mainText !== null) {
      try {
        const entries = parsePendingFile(mainText);
        await removeIfExists(projectDir, PENDING_TXS_TMP);
        return new PendingTxStore(projectDir, entries);
      } catch {
        // Fall through to recover from atomic .tmp if valid.
      }
    }
    const tmpText = await readOptionalText(projectDir, PENDING_TXS_TMP);
    if (tmpText !== null) {
      const entries = parsePendingFile(tmpText);
      await promoteOpfsFile(projectDir, PENDING_TXS_TMP, PENDING_TXS_FILE);
      return new PendingTxStore(projectDir, entries);
    }
    if (mainText !== null) {
      throw new StorageError(
        "CORRUPT_WAL_FRAME",
        "Corrupt pending-txs.json with no valid pending-txs.tmp.",
      );
    }
    return new PendingTxStore(projectDir, []);
  }

  list(): readonly LocalPendingTx[] {
    return this.entries;
  }

  async append(entry: LocalPendingTx): Promise<void> {
    const next = [...this.entries, entry];
    await writeAtomicPendingFile(this.projectDir, next);
    this.entries = next;
  }

  async clear(): Promise<void> {
    await writeAtomicPendingFile(this.projectDir, []);
    this.entries = [];
  }
}

/** Verifies `pending` chains contiguously from `syncedBaseRev` through `activeRev`. */
export function validatePendingTxContiguity(
  syncedBaseRev: number,
  activeRev: number,
  pending: readonly LocalPendingTx[],
): void {
  let cursor = syncedBaseRev;
  for (const item of pending) {
    if (item.tx.baseRev !== cursor) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `Pending local tx '${item.tx.txId}' baseRev (${item.tx.baseRev}) breaks contiguity at rev ${cursor}.`,
      );
    }
    const hdr = probeWalEnvelopeHeader(item.envelopeCbor);
    if (hdr.baseRev !== cursor || hdr.nextRev <= cursor) {
      throw new StorageError(
        "SYNC_PROTOCOL_ERROR",
        `Pending local tx '${item.tx.txId}' envelope revs [${hdr.baseRev} -> ${hdr.nextRev}] do not chain from ${cursor}.`,
      );
    }
    cursor = hdr.nextRev;
  }
  if (cursor !== activeRev) {
    throw new StorageError(
      "SYNC_PROTOCOL_ERROR",
      `Pending local txs end at rev ${cursor}, which does not match activeKernel rev ${activeRev}.`,
    );
  }
}
