import type { DpbAuditSummary, IDecodedFrameHandle, IDpbHandleAuditor } from "./types";

interface FrameLifecycleState {
  readonly openSeq: number;
  importSeq: number | null;
  encodeSeq: number | null;
  submitSeq: number | null;
  closeSeq: number | null;
  closed: boolean;
}

function hasUploadOrderingViolation(state: FrameLifecycleState): boolean {
  if (state.importSeq === null) {
    return false;
  }
  if (state.encodeSeq === null || state.submitSeq === null) {
    return true;
  }
  return state.importSeq > state.encodeSeq || state.encodeSeq > state.submitSeq;
}

function validateNonNegativeBytes(byteSize: number, action: string): void {
  if (!Number.isFinite(byteSize) || byteSize < 0) {
    throw new RangeError(`${action} expects non-negative finite byteSize, got ${byteSize}.`);
  }
}

class DpbHandleAuditor implements IDpbHandleAuditor {
  private readonly seenFrames = new WeakSet<IDecodedFrameHandle>();
  private readonly frameStates = new WeakMap<IDecodedFrameHandle, FrameLifecycleState>();
  private seq = 0;
  private openedFrames = 0;
  private closedFrames = 0;
  private concurrentOpenFrames = 0;
  private maxConcurrentOpenFrames = 0;
  private submitBeforeCloseViolations = 0;
  private liveVramBytes = 0;
  private peakVramBytes = 0;
  private allocatedTextures = 0;
  private destroyedTextures = 0;

  public onFrameOpen(frame: IDecodedFrameHandle): void {
    if (this.seenFrames.has(frame)) {
      return;
    }
    this.seq += 1;
    this.seenFrames.add(frame);
    this.frameStates.set(frame, {
      openSeq: this.seq,
      importSeq: null,
      encodeSeq: null,
      submitSeq: null,
      closeSeq: null,
      closed: false,
    });
    this.openedFrames += 1;
    this.concurrentOpenFrames += 1;
    if (this.concurrentOpenFrames > this.maxConcurrentOpenFrames) {
      this.maxConcurrentOpenFrames = this.concurrentOpenFrames;
    }
  }

  public onExternalTextureImport(frame: IDecodedFrameHandle): void {
    const state = this.frameStates.get(frame);
    if (state === undefined) {
      return;
    }
    this.seq += 1;
    state.importSeq = this.seq;
  }

  public onCommandEncode(frame: IDecodedFrameHandle): void {
    const state = this.frameStates.get(frame);
    if (state === undefined) {
      return;
    }
    this.seq += 1;
    state.encodeSeq = this.seq;
  }

  public onQueueSubmit(frame: IDecodedFrameHandle): void {
    const state = this.frameStates.get(frame);
    if (state === undefined) {
      return;
    }
    this.seq += 1;
    state.submitSeq = this.seq;
  }

  public onFrameClose(frame: IDecodedFrameHandle): void {
    const state = this.frameStates.get(frame);
    if (state === undefined || state.closed) {
      this.submitBeforeCloseViolations += 1;
      return;
    }
    this.seq += 1;
    state.closeSeq = this.seq;
    state.closed = true;
    this.closedFrames += 1;
    this.concurrentOpenFrames -= 1;
    if (hasUploadOrderingViolation(state)) {
      this.submitBeforeCloseViolations += 1;
    }
  }

  public onTextureAllocate(byteSize: number): void {
    validateNonNegativeBytes(byteSize, "onTextureAllocate");
    this.allocatedTextures += 1;
    this.liveVramBytes += byteSize;
    if (this.liveVramBytes > this.peakVramBytes) {
      this.peakVramBytes = this.liveVramBytes;
    }
  }

  public onTextureDestroy(byteSize: number): void {
    validateNonNegativeBytes(byteSize, "onTextureDestroy");
    this.destroyedTextures += 1;
    this.liveVramBytes = Math.max(0, this.liveVramBytes - byteSize);
  }

  public getSummary(): DpbAuditSummary {
    return {
      openedFrames: this.openedFrames,
      closedFrames: this.closedFrames,
      leakedFrames: this.openedFrames - this.closedFrames,
      maxConcurrentOpenFrames: this.maxConcurrentOpenFrames,
      submitBeforeCloseViolations: this.submitBeforeCloseViolations,
      peakVramBytes: this.peakVramBytes,
      allocatedTextures: this.allocatedTextures,
      destroyedTextures: this.destroyedTextures,
      liveTextures: this.allocatedTextures - this.destroyedTextures,
    };
  }
}

/**
 * Verifies a `DpbAuditSummary` shows zero leaked frames, zero submit-before-close violations,
 * zero live textures, and stays within concurrency and VRAM ceilings.
 */
export function assertCleanSummary(
  summary: DpbAuditSummary,
  maxAllowedConcurrentFrames = 1,
  maxAllowedVramBytes = Number.POSITIVE_INFINITY,
): void {
  if (summary.leakedFrames !== 0) {
    throw new Error(`DPB leak detected: ${summary.leakedFrames} unclosed VideoFrame handles.`);
  }
  if (summary.submitBeforeCloseViolations !== 0) {
    throw new Error(
      `DPB ordering violation: ${summary.submitBeforeCloseViolations} submit-before-close errors.`,
    );
  }
  if (summary.maxConcurrentOpenFrames > maxAllowedConcurrentFrames) {
    throw new Error(
      `DPB concurrency exceeded: ${summary.maxConcurrentOpenFrames} > ${maxAllowedConcurrentFrames}.`,
    );
  }
  if (summary.peakVramBytes > maxAllowedVramBytes) {
    throw new Error(`VRAM budget exceeded: ${summary.peakVramBytes} B > ${maxAllowedVramBytes} B.`);
  }
  if (summary.liveTextures !== 0) {
    throw new Error(`GPU texture leak detected: ${summary.liveTextures} textures still live.`);
  }
}

/**
 * Creates a hardware DPB handle & VRAM lifecycle auditor (`REQ-MED-03`, `REQ-PERF-05`).
 * Tracks `WeakSet`/`WeakMap` frame lifecycles so `onFrameOpen()` is idempotent.
 */
export function createDpbHandleAuditor(
  maxAllowedConcurrentFrames = 1,
  maxAllowedVramBytes = Number.POSITIVE_INFINITY,
): IDpbHandleAuditor {
  if (Number.isNaN(maxAllowedConcurrentFrames) || maxAllowedConcurrentFrames < 1) {
    throw new RangeError(
      `maxAllowedConcurrentFrames must be >= 1, got ${maxAllowedConcurrentFrames}.`,
    );
  }
  if (Number.isNaN(maxAllowedVramBytes) || maxAllowedVramBytes < 0) {
    throw new RangeError(`maxAllowedVramBytes must be >= 0, got ${maxAllowedVramBytes}.`);
  }
  return new DpbHandleAuditor();
}
