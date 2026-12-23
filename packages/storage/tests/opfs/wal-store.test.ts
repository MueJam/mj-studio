import { describe, expect, it } from "vitest";
import { StorageError } from "../../src/errors";
import {
  encodeSnapshotRecord,
  encodeWalFrame,
  probeWalEnvelopeHeader,
  WAL_HEADER_BYTES,
} from "../../src/opfs/wal-codec";
import { OpfsWalStore } from "../../src/opfs/wal-store";
import { type IKernelBridge, validateProjectId } from "../../src/types";
import { InMemoryOpfsRoot } from "../helpers/memory-opfs";

/** Minimal canonical CBOR encoder for test WalEnvelopes matching Rust `envelope.rs` keys. */
function encodeCborUInt(major: number, value: number): number[] {
  const prefix = major << 5;
  if (value <= 23) return [prefix | value];
  if (value <= 0xff) return [prefix | 24, value];
  if (value <= 0xffff) return [prefix | 25, (value >>> 8) & 0xff, value & 0xff];
  if (value <= 0xffff_ffff) {
    return [
      prefix | 26,
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ];
  }
  const hi = Math.floor(value / 0x1_0000_0000);
  const lo = value >>> 0;
  return [
    prefix | 27,
    (hi >>> 24) & 0xff,
    (hi >>> 16) & 0xff,
    (hi >>> 8) & 0xff,
    hi & 0xff,
    (lo >>> 24) & 0xff,
    (lo >>> 16) & 0xff,
    (lo >>> 8) & 0xff,
    lo & 0xff,
  ];
}

function encodeCborText(text: string): number[] {
  const raw = new TextEncoder().encode(text);
  return [...encodeCborUInt(3, raw.byteLength), ...raw];
}

function makeTestWalEnvelope(opts: {
  readonly schemaVer?: number;
  readonly baseRev: number;
  readonly nextRev: number;
  readonly includeUnknownFutureExt?: boolean;
}): Uint8Array {
  const pairs: number[][] = [];
  if (opts.schemaVer !== undefined) {
    pairs.push([...encodeCborText("schema_ver"), ...encodeCborUInt(0, opts.schemaVer)]);
  }
  pairs.push([...encodeCborText("base_rev"), ...encodeCborUInt(0, opts.baseRev)]);
  pairs.push([...encodeCborText("next_rev"), ...encodeCborUInt(0, opts.nextRev)]);
  if (opts.includeUnknownFutureExt) {
    pairs.push([
      ...encodeCborText("future_ext"),
      ...encodeCborUInt(5, 1),
      ...encodeCborText("x"),
      ...encodeCborUInt(0, 42),
    ]);
  }
  const out = [...encodeCborUInt(5, pairs.length)];
  for (const p of pairs) {
    out.push(...p);
  }
  return new Uint8Array(out);
}

class FakeKernelBridge implements IKernelBridge {
  rev = 0;
  readonly replayedEnvelopes: Uint8Array[] = [];
  snapshotPayload = new Uint8Array([0xa0]);

  loadSnapshotCbor(bytes: Uint8Array): void {
    this.snapshotPayload = bytes.slice();
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.rev = bytes.byteLength >= 4 ? view.getUint32(0, true) : 0;
  }

  replayWalEnvelopeCbor(bytes: Uint8Array): string {
    const hdr = probeWalEnvelopeHeader(bytes);
    if (hdr.baseRev !== this.rev) {
      throw new StorageError(
        "CORRUPT_WAL_FRAME",
        `base_rev mismatch: expected ${this.rev}, got ${hdr.baseRev}`,
      );
    }
    this.rev = hdr.nextRev;
    this.replayedEnvelopes.push(bytes.slice());
    return this.docHashHex();
  }

  canonicalSnapshotCbor(): Uint8Array {
    const out = new Uint8Array(8);
    new DataView(out.buffer).setUint32(0, this.rev >>> 0, true);
    return out;
  }

  validateWalEnvelopeCbor(_bytes: Uint8Array): Uint8Array {
    return new Uint8Array(32).fill(this.rev & 0xff);
  }

  snapshotRev(): number {
    return this.rev;
  }

  docHashHex(): string {
    return this.rev.toString(16).padStart(64, "0");
  }
}

describe("OpfsWalStore: crash-safe WAL, snapshot recovery, REQ-DATA-05 & <=250ms hydration", () => {
  it("initializes fresh MJWL header, holds exclusive lock, requests persist(), and fails closed on corrupt header", async () => {
    const root = new InMemoryOpfsRoot({ persistGranted: false });
    const projectId = validateProjectId("proj_wal_1");
    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    expect(root.persistCallCount).toBe(1);
    expect(store.isPersisted()).toBe(false);
    expect(root.countLockedHandles()).toBe(1);

    await expect(OpfsWalStore.open({ root, quotaProvider: root, projectId })).rejects.toMatchObject(
      { code: "LOCK_HELD" },
    );
    await store.close();
    expect(root.countLockedHandles()).toBe(0);

    // Corrupt header (< 8 bytes or bad magic) must fail closed without overwriting or leaking locks.
    root.setRawFile(["projects", projectId, "strata.wal"], new Uint8Array([0x01, 0x02, 0x03]));
    await expect(OpfsWalStore.open({ root, quotaProvider: root, projectId })).rejects.toMatchObject(
      { code: "CORRUPT_WAL_FRAME" },
    );
    expect(root.countLockedHandles()).toBe(0);

    root.setRawFile(
      ["projects", projectId, "strata.wal"],
      new TextEncoder().encode("BAD!12345678"),
    );
    await expect(OpfsWalStore.open({ root, quotaProvider: root, projectId })).rejects.toMatchObject(
      { code: "CORRUPT_WAL_FRAME" },
    );
    expect(root.countLockedHandles()).toBe(0);
  });

  it("preserves REQ-DATA-05 unknown CBOR fields, handles >2^32 nextRev int53, and rejects schema_ver=0", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_wal_cbor");
    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });

    const badZero = makeTestWalEnvelope({ schemaVer: 0, baseRev: 0, nextRev: 1 });
    await expect(store.appendEnvelope(badZero)).rejects.toMatchObject({
      code: "UNSUPPORTED_SCHEMA",
    });
    const badMissing = makeTestWalEnvelope({ baseRev: 0, nextRev: 1 });
    await expect(store.appendEnvelope(badMissing)).rejects.toMatchObject({
      code: "UNSUPPORTED_SCHEMA",
    });

    // High int53 nextRev with bit 31 set (> 2^32) + future schema_ver=2 + nested unknown map.
    const highRev = 0x1_8000_0005;
    const futureEnv = makeTestWalEnvelope({
      schemaVer: 2,
      baseRev: highRev - 1,
      nextRev: highRev,
      includeUnknownFutureExt: true,
    });
    await store.appendEnvelope(futureEnv);
    await store.close();

    const reopened = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const frames = reopened.readAllEnvelopes();
    expect(frames).toHaveLength(1);
    expect(frames[0]?.nextRev).toBe(highRev);
    expect(frames[0]?.envelopeCbor).toEqual(futureEnv);
    await reopened.close();
  });

  it("recovers cleanly from torn WAL tail (truncated bytes and bit-flipped CRC-32)", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_wal_torn");
    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    for (let i = 0; i < 4; i += 1) {
      await store.appendEnvelope(makeTestWalEnvelope({ schemaVer: 1, baseRev: i, nextRev: i + 1 }));
    }
    await store.close();

    // Case A: append a corrupted frame #5 (bit flip in payload).
    const raw = root.getRawFile(["projects", projectId, "strata.wal"]) ?? new Uint8Array(0);
    const frame5 = encodeWalFrame(makeTestWalEnvelope({ schemaVer: 1, baseRev: 4, nextRev: 5 }), 5);
    frame5[frame5.byteLength - 1] = (frame5[frame5.byteLength - 1] ?? 0) ^ 0xff;
    const corrupted = new Uint8Array(raw.byteLength + frame5.byteLength);
    corrupted.set(raw, 0);
    corrupted.set(frame5, raw.byteLength);
    root.setRawFile(["projects", projectId, "strata.wal"], corrupted);

    const reopened = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const kernel = new FakeKernelBridge();
    const hydrated = await reopened.hydrate(kernel);
    expect(hydrated.replayedCount).toBe(4);
    expect(hydrated.truncatedTailBytes).toBe(frame5.byteLength);
    expect(kernel.rev).toBe(4);
    expect(root.getRawFile(["projects", projectId, "strata.wal"])?.byteLength).toBe(raw.byteLength);
    await reopened.close();
  });

  it("skips compacted WAL frames after crash between snapshot.bin flush and strata.wal truncate", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_wal_crash_window");
    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    for (let i = 0; i < 5; i += 1) {
      await store.appendEnvelope(makeTestWalEnvelope({ schemaVer: 1, baseRev: i, nextRev: i + 1 }));
    }
    await store.close();

    // Simulate snapshot.bin already flushed at baseRev=3 while strata.wal was NOT truncated yet!
    const snapPayload = new Uint8Array(8);
    new DataView(snapPayload.buffer).setUint32(0, 3, true);
    const snapBytes = encodeSnapshotRecord({
      baseRev: 3,
      docHashBytes: new Uint8Array(32).fill(3),
      snapshotCbor: snapPayload,
    });
    root.setRawFile(["projects", projectId, "snapshot.bin"], snapBytes);

    const reopened = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const kernel = new FakeKernelBridge();
    const res = await reopened.hydrate(kernel);
    expect(res.snapshotLoaded).toBe(true);
    expect(res.baseRev).toBe(3);
    expect(res.skippedCompactedCount).toBe(3);
    expect(res.replayedCount).toBe(2);
    expect(kernel.rev).toBe(5);
    await reopened.close();
  });

  it("promotes valid snapshot.tmp when snapshot.bin is corrupt and persists synced-snapshot.bin", async () => {
    const root = new InMemoryOpfsRoot({ supportsMove: false });
    const projectId = validateProjectId("proj_wal_tmp_recover");
    const snapPayload = new Uint8Array(8);
    new DataView(snapPayload.buffer).setUint32(0, 7, true);
    const validSnap = encodeSnapshotRecord({
      baseRev: 7,
      docHashBytes: new Uint8Array(32).fill(7),
      snapshotCbor: snapPayload,
    });
    root.setRawFile(["projects", projectId, "snapshot.bin"], new Uint8Array([0xde, 0xad, 0xbe]));
    root.setRawFile(["projects", projectId, "snapshot.tmp"], validSnap);

    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const kernel = new FakeKernelBridge();
    const res = await store.hydrate(kernel);
    expect(res.snapshotLoaded).toBe(true);
    expect(res.recoveredFromTmpSnapshot).toBe(true);
    expect(kernel.rev).toBe(7);
    expect(root.getRawFile(["projects", projectId, "snapshot.tmp"])).toBeUndefined();

    // Persisted synced-snapshot.bin survives reload independently of snapshot.bin compaction.
    await store.saveSyncedSnapshot({
      baseRev: 7,
      docHashBytes: new Uint8Array(32).fill(7),
      snapshotCbor: snapPayload,
    });
    const synced = await store.loadSyncedSnapshot();
    expect(synced?.baseRev).toBe(7);
    expect(synced?.snapshotCbor).toEqual(snapPayload);
    await store.close();
  });

  it("compacts atomically and hydrates snapshot + 100 WAL envelopes well under 250 ms SLA", async () => {
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_wal_perf");
    const store = await OpfsWalStore.open({
      root,
      quotaProvider: root,
      projectId,
      options: { maxWalRecordsBeforeCompact: 500 },
    });
    const writerKernel = new FakeKernelBridge();
    for (let i = 0; i < 10; i += 1) {
      const env = makeTestWalEnvelope({ schemaVer: 1, baseRev: i, nextRev: i + 1 });
      writerKernel.replayWalEnvelopeCbor(env);
      await store.appendEnvelope(env);
    }
    const compactRes = await store.compact(writerKernel);
    expect(compactRes.baseRev).toBe(10);
    expect(root.getRawFile(["projects", projectId, "strata.wal"])?.byteLength).toBe(
      WAL_HEADER_BYTES,
    );

    for (let i = 10; i < 110; i += 1) {
      await store.appendEnvelope(makeTestWalEnvelope({ schemaVer: 1, baseRev: i, nextRev: i + 1 }));
    }
    await store.close();

    const reopened = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const readKernel = new FakeKernelBridge();
    const res = await reopened.hydrate(readKernel);
    expect(res.snapshotLoaded).toBe(true);
    expect(res.replayedCount).toBe(100);
    expect(readKernel.rev).toBe(110);
    expect(res.hydratedMs).toBeLessThanOrEqual(250);
    await reopened.close();
  });

  it("protects nextRev header with CRC-32, truncates unsafe int53 tail, skips >2^53 unknown CBOR fields, and rejects invalid UTF-8 keys", async () => {
    // 1. >2^53 u64 inside an unknown future CBOR key must be skipped cleanly (REQ-DATA-05).
    const u64MaxBytes = [0x1b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    const futureU64Env = new Uint8Array([
      ...encodeCborUInt(5, 4),
      ...encodeCborText("schema_ver"),
      ...encodeCborUInt(0, 1),
      ...encodeCborText("base_rev"),
      ...encodeCborUInt(0, 0),
      ...encodeCborText("next_rev"),
      ...encodeCborUInt(0, 1),
      ...encodeCborText("future_u64"),
      ...u64MaxBytes,
    ]);
    expect(probeWalEnvelopeHeader(futureU64Env).nextRev).toBe(1);

    // 2. Invalid UTF-8 bytes inside a CBOR key must map to StorageError("CORRUPT_WAL_FRAME").
    const badUtf8Key = new Uint8Array([0xa1, 0x62, 0xff, 0xfe, 0x01]);
    expect(() => probeWalEnvelopeHeader(badUtf8Key)).toThrow(StorageError);
    try {
      probeWalEnvelopeHeader(badUtf8Key);
    } catch (err) {
      expect((err as StorageError).code).toBe("CORRUPT_WAL_FRAME");
    }

    // 3. Bit-flip in nextRev header bytes [8..16) MUST be caught by CRC-32 and truncated cleanly.
    const root = new InMemoryOpfsRoot();
    const projectId = validateProjectId("proj_wal_crc_hdr");
    const store = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    await store.appendEnvelope(makeTestWalEnvelope({ schemaVer: 1, baseRev: 0, nextRev: 1 }));
    await store.close();

    const baseRaw = root.getRawFile(["projects", projectId, "strata.wal"]) ?? new Uint8Array(0);
    const badNextRevFrame = encodeWalFrame(
      makeTestWalEnvelope({ schemaVer: 1, baseRev: 1, nextRev: 2 }),
      2,
    );
    badNextRevFrame[8] = (badNextRevFrame[8] ?? 0) ^ 0x01; // flip bit inside nextRevLo!
    const combined = new Uint8Array(baseRaw.byteLength + badNextRevFrame.byteLength);
    combined.set(baseRaw, 0);
    combined.set(badNextRevFrame, baseRaw.byteLength);
    root.setRawFile(["projects", projectId, "strata.wal"], combined);

    const reopened = await OpfsWalStore.open({ root, quotaProvider: root, projectId });
    const k = new FakeKernelBridge();
    const res = await reopened.hydrate(k);
    expect(res.replayedCount).toBe(1);
    expect(res.truncatedTailBytes).toBe(badNextRevFrame.byteLength);
    expect(k.rev).toBe(1);
    await reopened.close();

    // 4. Bit-flip in snapshot.bin baseRev [16..24) or docHash [24..56) MUST fail CRC-32 and promote snapshot.tmp!
    const snapPayload = new Uint8Array(8);
    new DataView(snapPayload.buffer).setUint32(0, 5, true);
    const goodSnap = encodeSnapshotRecord({
      baseRev: 5,
      docHashBytes: new Uint8Array(32).fill(5),
      snapshotCbor: snapPayload,
    });
    const flippedBaseRevSnap = goodSnap.slice();
    flippedBaseRevSnap[16] = (flippedBaseRevSnap[16] ?? 0) ^ 0x01;
    const pidSnap = validateProjectId("proj_snap_hdr_crc");
    root.setRawFile(["projects", pidSnap, "snapshot.bin"], flippedBaseRevSnap);
    root.setRawFile(["projects", pidSnap, "snapshot.tmp"], goodSnap);

    const s2 = await OpfsWalStore.open({ root, quotaProvider: root, projectId: pidSnap });
    const k2 = new FakeKernelBridge();
    const h2 = await s2.hydrate(k2);
    expect(h2.recoveredFromTmpSnapshot).toBe(true);
    expect(h2.baseRev).toBe(5);
    await s2.close();
  });
});
