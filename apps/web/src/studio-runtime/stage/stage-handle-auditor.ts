/**
 * Deterministic handle lifecycle auditor for stage `VideoFrame` and `AudioData` handles (`T-039`).
 * Guarantees `openVideoFrames === 0` and `openAudioData === 0` after every tick, scrub, stop, or dispose.
 */
export interface ClosableMediaHandle {
  close(): void;
}

export interface StageHandleSnapshot {
  readonly openVideoFrames: number;
  readonly openAudioData: number;
  readonly totalVideoFramesOpened: number;
  readonly totalVideoFramesClosed: number;
  readonly totalAudioDataOpened: number;
  readonly totalAudioDataClosed: number;
}

export class StageHandleAuditor {
  private openVideoFrames = 0;
  private openAudioData = 0;
  private totalVideoFramesOpened = 0;
  private totalVideoFramesClosed = 0;
  private totalAudioDataOpened = 0;
  private totalAudioDataClosed = 0;

  /** Registers an open `VideoFrame` and returns an idempotent closer that always balances counters. */
  public trackVideoFrame(frame: ClosableMediaHandle): () => void {
    this.openVideoFrames += 1;
    this.totalVideoFramesOpened += 1;
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      try {
        frame.close();
      } finally {
        this.openVideoFrames = Math.max(0, this.openVideoFrames - 1);
        this.totalVideoFramesClosed += 1;
      }
    };
  }

  /** Registers an open `AudioData` handle and returns an idempotent closer. */
  public trackAudioData(audioData: ClosableMediaHandle): () => void {
    this.openAudioData += 1;
    this.totalAudioDataOpened += 1;
    let closed = false;
    return () => {
      if (closed) return;
      closed = true;
      try {
        audioData.close();
      } finally {
        this.openAudioData = Math.max(0, this.openAudioData - 1);
        this.totalAudioDataClosed += 1;
      }
    };
  }

  public snapshot(): StageHandleSnapshot {
    return {
      openVideoFrames: this.openVideoFrames,
      openAudioData: this.openAudioData,
      totalVideoFramesOpened: this.totalVideoFramesOpened,
      totalVideoFramesClosed: this.totalVideoFramesClosed,
      totalAudioDataOpened: this.totalAudioDataOpened,
      totalAudioDataClosed: this.totalAudioDataClosed,
    };
  }
}

/** Runs `consume` (e.g. `audioData.copyTo(...)`) and guarantees `audioData.close()` in `finally`. */
export function withManagedAudioData<T>(
  auditor: StageHandleAuditor,
  audioData: ClosableMediaHandle,
  consume: () => T,
): T {
  const close = auditor.trackAudioData(audioData);
  try {
    return consume();
  } finally {
    close();
  }
}
