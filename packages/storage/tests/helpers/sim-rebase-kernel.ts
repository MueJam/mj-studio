import {
  assetSha256,
  FLICKS_PER_SECOND,
  nonNegativeFlicks,
  OrphanAnchorPolicy,
  revisionNumber,
  SCHEMA_VERSION,
  type TimelineOp,
  type Transaction,
  TransactionActor,
  trackId,
  transactionId,
} from "@muejam/sdk";
import { probeWalEnvelopeHeader } from "../../src/opfs/cbor-probe";
import type { IKernelRebaseBridge } from "../../src/sync/rebase-types";

export const SEC = FLICKS_PER_SECOND;
export const SIM_SHA = assetSha256(
  "1111111111111111111111111111111111111111111111111111111111111111",
);
export const T_MAIN = trackId("t_main");
export const T_OV = trackId("t_ov");

export interface SimClip {
  id: string;
  track: string;
  startFlicks: number;
  durationFlicks: number;
  anchorParentId?: string;
  anchorOffsetFlicks?: number;
  text?: string;
}

/** Deterministic magnetic + Eq. 3 anchor kernel double shared by rebase and worker tests. */
export class SimRebaseKernel implements IKernelRebaseBridge {
  rev: number;
  mainClips: SimClip[];
  overlayClips: SimClip[];
  reconcileCallCount = 0;

  constructor(rev = 0, mainClips: SimClip[] = [], overlayClips: SimClip[] = []) {
    this.rev = rev;
    this.mainClips = mainClips.map((c) => ({ ...c }));
    this.overlayClips = overlayClips.map((c) => ({ ...c }));
  }

  private repackMain(): void {
    let cursor = 0;
    for (const c of this.mainClips) {
      c.startFlicks = cursor;
      cursor += c.durationFlicks;
    }
  }

  fork(): IKernelRebaseBridge {
    return new SimRebaseKernel(this.rev, this.mainClips, this.overlayClips);
  }

  loadSnapshotCbor(bytes: Uint8Array): void {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
      rev: number;
      mainClips: SimClip[];
      overlayClips: SimClip[];
    };
    this.rev = parsed.rev;
    this.mainClips = parsed.mainClips.map((c) => ({ ...c }));
    this.overlayClips = parsed.overlayClips.map((c) => ({ ...c }));
  }

  canonicalSnapshotCbor(): Uint8Array {
    return new TextEncoder().encode(
      JSON.stringify({
        rev: this.rev,
        mainClips: this.mainClips,
        overlayClips: this.overlayClips,
      }),
    );
  }

  validateWalEnvelopeCbor(): Uint8Array {
    return new Uint8Array(32).fill(this.rev & 0xff);
  }

  snapshotRev(): number {
    return this.rev;
  }

  docHashHex(): string {
    const raw = JSON.stringify({ main: this.mainClips, ov: this.overlayClips });
    let h = 0;
    for (let i = 0; i < raw.length; i += 1) {
      h = (Math.imul(31, h) + raw.charCodeAt(i)) >>> 0;
    }
    return `${this.rev.toString(16).padStart(8, "0")}${h.toString(16).padStart(56, "0")}`;
  }

  hasClip(id: string): boolean {
    return this.mainClips.some((c) => c.id === id) || this.overlayClips.some((c) => c.id === id);
  }

  getClipStartFlicks(id: string) {
    const found =
      this.mainClips.find((c) => c.id === id) ?? this.overlayClips.find((c) => c.id === id);
    return found !== undefined ? nonNegativeFlicks(found.startFlicks) : null;
  }

  replayWalEnvelopeCbor(bytes: Uint8Array): string {
    if (bytes.byteLength > 0 && bytes[0] !== 0x7b) {
      const hdr = probeWalEnvelopeHeader(bytes);
      if (hdr.nextRev <= this.rev) {
        throw new Error(`Non-monotonic CBOR next_rev ${hdr.nextRev} <= ${this.rev}`);
      }
      const simOp = extractSimOpFromCbor(bytes);
      if (simOp !== null) {
        this.applyOpInternal(simOp);
      }
      this.rev = hdr.nextRev;
      return this.docHashHex();
    }
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as {
      readonly rev: number;
      readonly op: TimelineOp;
      readonly insertAtFront?: boolean;
    };
    if (payload.insertAtFront && payload.op.op === "add_clip") {
      this.mainClips.unshift({
        id: payload.op.clip.clipId,
        track: payload.op.clip.trackId,
        startFlicks: 0,
        durationFlicks: payload.op.clip.durationFlicks,
      });
      this.repackMain();
      this.reconcileAnchors(0);
    } else {
      this.applyOpInternal(payload.op);
    }
    this.rev = payload.rev;
    return this.docHashHex();
  }

  applyLocalOpByClipId(op: TimelineOp): Uint8Array {
    this.applyOpInternal(op);
    this.rev += 1;
    return new TextEncoder().encode(JSON.stringify({ rev: this.rev, op }));
  }

  private applySplit(clipIdRaw: string, splitAtFlicks: number, rightClipId: string): void {
    const idx = this.mainClips.findIndex((x) => x.id === clipIdRaw);
    const c = idx >= 0 ? this.mainClips[idx] : undefined;
    if (c === undefined) throw new Error(`Clip not found: ${clipIdRaw}`);
    const leftDur = splitAtFlicks - c.startFlicks;
    const rightDur = c.durationFlicks - leftDur;
    if (leftDur <= 0 || rightDur <= 0) throw new Error("Split point out of bounds");
    c.durationFlicks = leftDur;
    this.mainClips.splice(idx + 1, 0, {
      id: rightClipId,
      track: c.track,
      startFlicks: splitAtFlicks,
      durationFlicks: rightDur,
    });
    this.repackMain();
    for (const ov of this.overlayClips) {
      if (ov.anchorParentId === c.id && (ov.anchorOffsetFlicks ?? 0) >= leftDur) {
        ov.anchorParentId = rightClipId;
        ov.anchorOffsetFlicks = (ov.anchorOffsetFlicks ?? 0) - leftDur;
      }
    }
  }

  private applyAddClip(op: Extract<TimelineOp, { readonly op: "add_clip" }>): void {
    const target = op.clip.trackId === T_MAIN ? this.mainClips : this.overlayClips;
    target.push({
      id: op.clip.clipId,
      track: op.clip.trackId,
      startFlicks: op.clip.startFlicks,
      durationFlicks: op.clip.durationFlicks,
    });
    if (op.clip.trackId === T_MAIN) this.repackMain();
  }

  private applyDelete(clipIdRaw: string, policy?: OrphanAnchorPolicy): void {
    this.mainClips = this.mainClips.filter((x) => x.id !== clipIdRaw);
    this.repackMain();
    if (policy === OrphanAnchorPolicy.CascadeDelete) {
      this.overlayClips = this.overlayClips.filter((ov) => ov.anchorParentId !== clipIdRaw);
    }
  }

  private applyOpInternal(op: TimelineOp): void {
    switch (op.op) {
      case "add_clip":
        this.applyAddClip(op);
        return;
      case "trim_clip": {
        const c = this.mainClips.find((x) => x.id === op.clipId);
        if (c === undefined) throw new Error(`Clip not found: ${op.clipId}`);
        c.durationFlicks = op.durationFlicks;
        this.repackMain();
        return;
      }
      case "split_clip":
        this.applySplit(op.clipId, op.splitAtFlicks, op.rightClipId);
        return;
      case "ripple_delete":
        this.applyDelete(op.clipId, op.orphanPolicy);
        return;
      case "set_transform":
      case "set_caption_text": {
        const ov = this.overlayClips.find((x) => x.id === op.clipId);
        if (ov === undefined) throw new Error(`Clip not found: ${op.clipId}`);
        if (op.op === "set_caption_text") ov.text = op.text;
        return;
      }
      default:
        return;
    }
  }

  reconcileAnchors(_policyCode: number): Uint8Array | null {
    this.reconcileCallCount += 1;
    let moved = false;
    for (const ov of this.overlayClips) {
      if (ov.anchorParentId === undefined) continue;
      const parent = this.mainClips.find((c) => c.id === ov.anchorParentId);
      if (parent !== undefined) {
        const expected = parent.startFlicks + (ov.anchorOffsetFlicks ?? 0);
        if (ov.startFlicks !== expected) {
          ov.startFlicks = expected;
          moved = true;
        }
      }
    }
    return moved
      ? new TextEncoder().encode(JSON.stringify({ rev: this.rev, reconciled: true }))
      : null;
  }
}

function encodeCborUIntSim(major: number, value: number): number[] {
  const prefix = major << 5;
  if (value <= 23) return [prefix | value];
  if (value <= 0xff) return [prefix | 24, value];
  if (value <= 0xffff) return [prefix | 25, (value >>> 8) & 0xff, value & 0xff];
  return [
    prefix | 26,
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ];
}

function encodeCborTextSim(text: string): number[] {
  const raw = new TextEncoder().encode(text);
  return [...encodeCborUIntSim(3, raw.byteLength), ...raw];
}

const SIM_OP_MARKER = new Uint8Array([0x66, 0x73, 0x69, 0x6d, 0x5f, 0x6f, 0x70]);

function findMarkerOffset(bytes: Uint8Array, marker: Uint8Array): number {
  const limit = bytes.byteLength - marker.byteLength - 1;
  for (let i = 0; i <= limit; i += 1) {
    if (marker.every((b, j) => bytes[i + j] === b)) {
      return i + marker.byteLength;
    }
  }
  return -1;
}

function extractSimOpFromCbor(bytes: Uint8Array): TimelineOp | null {
  let pos = findMarkerOffset(bytes, SIM_OP_MARKER);
  if (pos < 0) return null;
  const head = bytes[pos] ?? 0;
  if (head >> 5 !== 3) return null;
  const addl = head & 0x1f;
  pos += 1;
  let len = addl;
  if (addl === 24) {
    len = bytes[pos] ?? 0;
    pos += 1;
  } else if (addl === 25) {
    len = ((bytes[pos] ?? 0) << 8) | (bytes[pos + 1] ?? 0);
    pos += 2;
  }
  return JSON.parse(new TextDecoder().decode(bytes.subarray(pos, pos + len))) as TimelineOp;
}

/** Encodes a canonical CBOR WAL envelope understood by both `OpfsWalStore` and `SimRebaseKernel`. */
export function encodeSimCborEnvelope(
  baseRev: number,
  nextRev: number,
  op?: TimelineOp,
): Uint8Array {
  const pairs: number[][] = [
    [...encodeCborTextSim("schema_ver"), ...encodeCborUIntSim(0, 1)],
    [...encodeCborTextSim("base_rev"), ...encodeCborUIntSim(0, baseRev)],
    [...encodeCborTextSim("next_rev"), ...encodeCborUIntSim(0, nextRev)],
  ];
  if (op !== undefined) {
    pairs.push([...encodeCborTextSim("sim_op"), ...encodeCborTextSim(JSON.stringify(op))]);
  }
  const out = [...encodeCborUIntSim(5, pairs.length)];
  for (const p of pairs) out.push(...p);
  return new Uint8Array(out);
}

export function makeSimTx(id: string, baseRev: number, ops: readonly TimelineOp[]): Transaction {
  return {
    schemaVersion: SCHEMA_VERSION,
    txId: transactionId(id),
    baseRev: revisionNumber(baseRev),
    ops,
    provenance: { actor: TransactionActor.Human, label: id },
  };
}

export function makeBaseSimKernel(): SimRebaseKernel {
  return new SimRebaseKernel(
    1,
    [
      { id: "c1", track: T_MAIN, startFlicks: 0, durationFlicks: 4 * SEC },
      { id: "c2", track: T_MAIN, startFlicks: 4 * SEC, durationFlicks: 4 * SEC },
    ],
    [
      {
        id: "o1",
        track: T_OV,
        startFlicks: 7 * SEC,
        durationFlicks: 1 * SEC,
        anchorParentId: "c2",
        anchorOffsetFlicks: 3 * SEC,
      },
    ],
  );
}
