import type { AudioHandleAuditSummary, AudioSampleHandle, IAudioHandleAuditor } from "./types";

interface AudioHandleLifecycleState {
  closed: boolean;
}

class AudioHandleAuditor implements IAudioHandleAuditor {
  private readonly seenHandles = new WeakSet<AudioSampleHandle>();
  private readonly handleStates = new WeakMap<AudioSampleHandle, AudioHandleLifecycleState>();
  private openedHandles = 0;
  private closedHandles = 0;
  private concurrentOpenHandles = 0;
  private maxConcurrentOpenHandles = 0;
  private doubleCloseViolations = 0;

  public onAudioOpen(handle: AudioSampleHandle): void {
    if (this.seenHandles.has(handle)) {
      return;
    }
    this.seenHandles.add(handle);
    this.handleStates.set(handle, { closed: false });
    this.openedHandles += 1;
    this.concurrentOpenHandles += 1;
    if (this.concurrentOpenHandles > this.maxConcurrentOpenHandles) {
      this.maxConcurrentOpenHandles = this.concurrentOpenHandles;
    }
  }

  public onAudioClose(handle: AudioSampleHandle): void {
    const state = this.handleStates.get(handle);
    if (state === undefined || state.closed) {
      this.doubleCloseViolations += 1;
      return;
    }
    state.closed = true;
    this.closedHandles += 1;
    this.concurrentOpenHandles -= 1;
  }

  public getSummary(): AudioHandleAuditSummary {
    return {
      openedHandles: this.openedHandles,
      closedHandles: this.closedHandles,
      leakedHandles: this.openedHandles - this.closedHandles,
      maxConcurrentOpenHandles: this.maxConcurrentOpenHandles,
      doubleCloseViolations: this.doubleCloseViolations,
    };
  }
}

/**
 * Verifies an `AudioHandleAuditSummary` has zero leaked handles, zero double-close
 * violations, and never exceeds the allowed peak concurrent open handles.
 */
export function assertCleanAudioSummary(
  summary: AudioHandleAuditSummary,
  maxConcurrentOpen = 1,
): void {
  if (summary.leakedHandles !== 0) {
    throw new Error(`Audio handle leak detected: ${summary.leakedHandles} unclosed handles.`);
  }
  if (summary.doubleCloseViolations !== 0) {
    throw new Error(
      `Audio double-close violation: ${summary.doubleCloseViolations} duplicate or unopened closes.`,
    );
  }
  if (summary.maxConcurrentOpenHandles > maxConcurrentOpen) {
    throw new Error(
      `Audio handle concurrency exceeded: ${summary.maxConcurrentOpenHandles} > ${maxConcurrentOpen}.`,
    );
  }
}

/**
 * Creates an idempotent `WeakSet`-backed lifecycle auditor for decoded `AudioSample`
 * / `AudioData` handles (`REQ-MED-06`).
 */
export function createAudioHandleAuditor(maxConcurrentOpen = 1): IAudioHandleAuditor {
  if (Number.isNaN(maxConcurrentOpen) || maxConcurrentOpen < 1) {
    throw new RangeError(`maxConcurrentOpen must be >= 1, got ${maxConcurrentOpen}.`);
  }
  return new AudioHandleAuditor();
}
