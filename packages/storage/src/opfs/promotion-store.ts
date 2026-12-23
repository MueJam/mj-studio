import type { AssetSha256 } from "@muejam/sdk";
import { z } from "zod";
import { isStorageError, StorageError } from "../errors";
import { type AssetPromotionRecord, type PromotionState, validateAssetSha256 } from "../types";
import { type IOpfsDirectoryHandle, promoteOpfsFile } from "./ports";

const PROMOTION_INDEX_FILE = "promotion-index.json";
const PROMOTION_INDEX_TMP = "promotion-index.tmp";
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder("utf-8", { fatal: true });

const PromotionStateSchema = z.enum([
  "LocalOnly",
  "Hashing",
  "Uploading",
  "Verified",
  "CloudBacked",
]);

const PromotionEntrySchema = z.object({
  assetSha256: z.string().regex(/^[0-9a-f]{64}$/),
  state: PromotionStateSchema,
  updatedAtMs: z.number().finite().nonnegative(),
  r2Key: z.string().min(1).optional(),
  lastError: z.string().optional(),
});

const PromotionFileSchema = z.object({
  schemaVer: z.literal(1),
  entries: z.array(PromotionEntrySchema),
});

const ALLOWED_TRANSITIONS: Readonly<Record<PromotionState, readonly PromotionState[]>> = {
  LocalOnly: ["Hashing"],
  Hashing: ["Uploading", "LocalOnly"],
  Uploading: ["Verified", "LocalOnly"],
  Verified: ["CloudBacked", "LocalOnly"],
  CloudBacked: ["CloudBacked", "LocalOnly"],
};

function normalizeRecord(raw: z.infer<typeof PromotionEntrySchema>): AssetPromotionRecord {
  const sha = validateAssetSha256(raw.assetSha256);
  const base: AssetPromotionRecord = {
    assetSha256: sha,
    state: raw.state,
    updatedAtMs: raw.updatedAtMs,
    ...(raw.r2Key !== undefined ? { r2Key: raw.r2Key } : {}),
    ...(raw.lastError !== undefined ? { lastError: raw.lastError } : {}),
  };
  return base;
}

async function readOptionalText(dir: IOpfsDirectoryHandle, name: string): Promise<string | null> {
  try {
    const handle = await dir.getFileHandle(name, { create: false });
    const file = await handle.getFile();
    return TEXT_DECODER.decode(new Uint8Array(await file.arrayBuffer()));
  } catch (err) {
    if (isStorageError(err, "BLOB_NOT_FOUND")) {
      return null;
    }
    throw err;
  }
}

async function writeAtomicJson(
  dir: IOpfsDirectoryHandle,
  tmpName: string,
  finalName: string,
  payload: unknown,
): Promise<void> {
  const bytes = TEXT_ENCODER.encode(JSON.stringify(payload));
  const tmpFile = await dir.getFileHandle(tmpName, { create: true });
  const handle = await tmpFile.createSyncAccessHandle();
  try {
    handle.truncate(0);
    handle.write(bytes, { at: 0 });
    handle.flush();
  } finally {
    handle.close();
  }
  await promoteOpfsFile(dir, tmpName, finalName);
}

function parsePromotionJson(rawText: string): Map<AssetSha256, AssetPromotionRecord> {
  const parsed = PromotionFileSchema.safeParse(JSON.parse(rawText));
  if (!parsed.success) {
    throw new StorageError("CORRUPT_WAL_FRAME", "Invalid promotion-index.json schema.");
  }
  const map = new Map<AssetSha256, AssetPromotionRecord>();
  for (const entry of parsed.data.entries) {
    const normalized = normalizeRecord(entry);
    map.set(normalized.assetSha256, normalized);
  }
  return map;
}

async function removeIfPresent(dir: IOpfsDirectoryHandle, name: string): Promise<void> {
  try {
    await dir.removeEntry(name);
  } catch (err) {
    if (!isStorageError(err, "BLOB_NOT_FOUND")) {
      throw err;
    }
  }
}

/**
 * Durable cloud-promotion state ledger (`promotion-index.json`, `REQ-DATA-02`, `T-027` seam),
 * strictly isolated from regenerable LRU cache resets.
 */
export class PromotionStore {
  private readonly projectDir: IOpfsDirectoryHandle;
  private readonly records: Map<AssetSha256, AssetPromotionRecord>;
  private readonly clockMs: () => number;

  private constructor(
    projectDir: IOpfsDirectoryHandle,
    records: Map<AssetSha256, AssetPromotionRecord>,
    clockMs: () => number,
  ) {
    this.projectDir = projectDir;
    this.records = records;
    this.clockMs = clockMs;
  }

  static async load(
    projectDir: IOpfsDirectoryHandle,
    clockMs: () => number = () => Date.now(),
  ): Promise<PromotionStore> {
    const mainText = await readOptionalText(projectDir, PROMOTION_INDEX_FILE);
    if (mainText !== null) {
      try {
        const records = parsePromotionJson(mainText);
        await removeIfPresent(projectDir, PROMOTION_INDEX_TMP);
        return new PromotionStore(projectDir, records, clockMs);
      } catch {
        // Fall through to recover from atomic .tmp if main was torn mid-promote.
      }
    }
    const tmpText = await readOptionalText(projectDir, PROMOTION_INDEX_TMP);
    if (tmpText !== null) {
      const records = parsePromotionJson(tmpText);
      await promoteOpfsFile(projectDir, PROMOTION_INDEX_TMP, PROMOTION_INDEX_FILE);
      return new PromotionStore(projectDir, records, clockMs);
    }
    if (mainText !== null) {
      throw new StorageError(
        "CORRUPT_WAL_FRAME",
        "Corrupt promotion-index.json with no recoverable promotion-index.tmp.",
      );
    }
    return new PromotionStore(projectDir, new Map(), clockMs);
  }

  getState(assetSha256: AssetSha256): AssetPromotionRecord {
    const existing = this.records.get(assetSha256);
    if (existing !== undefined) {
      return existing;
    }
    return { assetSha256, state: "LocalOnly", updatedAtMs: 0 };
  }

  async transition(
    assetSha256: AssetSha256,
    nextState: PromotionState,
    detail?: { readonly r2Key?: string; readonly errorMessage?: string },
  ): Promise<AssetPromotionRecord> {
    const current = this.getState(assetSha256);
    const allowed = ALLOWED_TRANSITIONS[current.state];
    if (!allowed.includes(nextState)) {
      throw new StorageError(
        "INVALID_PROMOTION_TRANSITION",
        `Illegal promotion transition ${current.state} -> ${nextState} for ${assetSha256}.`,
      );
    }
    const resolvedR2Key = detail?.r2Key ?? current.r2Key;
    if (
      nextState === "CloudBacked" &&
      (resolvedR2Key === undefined || resolvedR2Key.length === 0)
    ) {
      throw new StorageError(
        "INVALID_PROMOTION_TRANSITION",
        "Transition to CloudBacked requires a non-empty r2Key.",
      );
    }
    const nextRecord: AssetPromotionRecord = {
      assetSha256,
      state: nextState,
      updatedAtMs: this.clockMs(),
      ...(nextState !== "LocalOnly" && resolvedR2Key !== undefined ? { r2Key: resolvedR2Key } : {}),
      ...(detail?.errorMessage !== undefined ? { lastError: detail.errorMessage } : {}),
    };
    this.records.set(assetSha256, nextRecord);
    await writeAtomicJson(this.projectDir, PROMOTION_INDEX_TMP, PROMOTION_INDEX_FILE, {
      schemaVer: 1,
      entries: [...this.records.values()],
    });
    return nextRecord;
  }
}
