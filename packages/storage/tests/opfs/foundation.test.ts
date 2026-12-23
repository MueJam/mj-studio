import { describe, expect, it } from "vitest";
import { StorageError } from "../../src/errors";
import { computeCrc32 } from "../../src/opfs/crc32";
import { promoteOpfsFile } from "../../src/opfs/ports";
import { validateAssetSha256, validateExportId, validateProjectId } from "../../src/types";
import { InMemoryOpfsRoot } from "../helpers/memory-opfs";

const VALID_SHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

describe("storage foundation: path guards, CRC-32, OPFS locks & promotion", () => {
  it("validates projectId, assetSha256, and exportId failing closed on traversal", () => {
    expect(validateProjectId("proj_01-abc")).toBe("proj_01-abc");
    for (const bad of ["../escape", "a/b", "a\\b", "", " ", "x".repeat(129), "bad.dot"]) {
      expect(() => validateProjectId(bad)).toThrow(StorageError);
      try {
        validateProjectId(bad);
      } catch (err) {
        expect((err as StorageError).code).toBe("INVALID_PATH_ID");
      }
    }

    expect(validateAssetSha256(VALID_SHA)).toBe(VALID_SHA);
    for (const badSha of ["", "ABC".padEnd(64, "0"), "../".padEnd(64, "a"), "0".repeat(63)]) {
      expect(() => validateAssetSha256(badSha)).toThrow(StorageError);
    }

    expect(validateExportId("exp_2026-01")).toBe("exp_2026-01");
    expect(() => validateExportId("../exp")).toThrow(StorageError);
  });

  it("matches the IEEE 802.3 CRC-32 check vector", () => {
    const checkBytes = new TextEncoder().encode("123456789");
    expect(computeCrc32(checkBytes)).toBe(0xcbf43926);
    expect(computeCrc32(new Uint8Array(0))).toBe(0);
  });

  it("enforces exclusive SyncAccessHandle locks and releases on close()", async () => {
    const root = new InMemoryOpfsRoot();
    const dir = await root.getDirectoryHandle("proj_a", { create: true });
    const file = await dir.getFileHandle("strata.wal", { create: true });
    const handle1 = await file.createSyncAccessHandle();

    await expect(file.createSyncAccessHandle()).rejects.toMatchObject({
      code: "LOCK_HELD",
    });

    handle1.close();
    const handle2 = await file.createSyncAccessHandle();
    expect(handle2.getSize()).toBe(0);
    handle2.close();
  });

  it("atomically promotes .tmp files under both Chromium move() and Safari fallback", async () => {
    for (const supportsMove of [true, false]) {
      const root = new InMemoryOpfsRoot({ supportsMove });
      const dir = await root.getDirectoryHandle("proj_b", { create: true });
      const tmp = await dir.getFileHandle("snapshot.tmp", { create: true });
      const h = await tmp.createSyncAccessHandle();
      const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
      h.write(payload, { at: 0 });
      h.flush();
      h.close();

      await promoteOpfsFile(dir, "snapshot.tmp", "snapshot.bin");

      const finalHandle = await dir.getFileHandle("snapshot.bin", { create: false });
      const finalFile = await finalHandle.getFile();
      expect(finalFile.size).toBe(payload.byteLength);
      expect(new Uint8Array(await finalFile.arrayBuffer())).toEqual(payload);
      await expect(dir.getFileHandle("snapshot.tmp", { create: false })).rejects.toThrow();
    }
  });
});
