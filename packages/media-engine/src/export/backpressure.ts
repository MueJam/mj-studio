import {
  ExportError,
  type IEncodedExportPacket,
  type IExportMuxOutput,
  type IQueueDequeueSource,
  MAX_DEQUEUE_WAITS_PER_SUBMISSION,
} from "./types";

function toAbortExportError(signal: AbortSignal, fallbackMessage: string): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new ExportError("EXPORT_ABORTED", fallbackMessage);
}

/**
 * Waits for a single `"dequeue"` event from either `VideoEncoder` or `AudioEncoder`,
 * rejecting immediately if `signal` aborts and removing both listeners unconditionally.
 */
export async function waitForQueueDequeue(
  source: IQueueDequeueSource,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) {
    throw toAbortExportError(signal, "Export aborted while awaiting encoder dequeue.");
  }
  let onDequeue = (): void => {};
  let onAbort = (): void => {};
  try {
    await new Promise<void>((resolve, reject) => {
      onDequeue = (): void => resolve();
      onAbort = (): void =>
        reject(
          signal !== undefined
            ? toAbortExportError(signal, "Export aborted while awaiting encoder dequeue.")
            : new ExportError("EXPORT_ABORTED", "Export aborted."),
        );
      source.addEventListener("dequeue", onDequeue);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  } finally {
    source.removeEventListener("dequeue", onDequeue);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Enforces `encodeQueueSize <= limit` (`VideoEncoder > 6`, `AudioEncoder > 8`). */
export async function gateEncoderBackpressure(
  source: IQueueDequeueSource,
  limit: number,
  label: string,
  signal?: AbortSignal,
): Promise<void> {
  let waits = 0;
  while (source.encodeQueueSize > limit) {
    if (signal?.aborted) {
      throw toAbortExportError(signal, `Export aborted during ${label} backpressure.`);
    }
    if (waits >= MAX_DEQUEUE_WAITS_PER_SUBMISSION) {
      throw new ExportError(
        "BACKPRESSURE_TIMEOUT",
        `${label} exceeded MAX_DEQUEUE_WAITS_PER_SUBMISSION (${MAX_DEQUEUE_WAITS_PER_SUBMISSION}).`,
      );
    }
    waits += 1;
    await waitForQueueDequeue(source, signal);
  }
}

export interface ExportMuxCoordinator {
  onVideoChunk(chunk: IEncodedExportPacket, metadata?: Record<string, unknown>): Promise<void>;
  onAudioChunk(chunk: IEncodedExportPacket, metadata?: Record<string, unknown>): Promise<void>;
  markAborted(): void;
  assertNoMuxError(): void;
  awaitPending(): Promise<void>;
  getVideoByteLength(): number;
  getAudioByteLength(): number;
  getVideoPacketCount(): number;
  getAudioPacketCount(): number;
}

interface MuxState {
  readonly output: IExportMuxOutput;
  readonly onFatalError: (err: unknown) => void;
  muxError: unknown;
  aborted: boolean;
  queue: Promise<void>;
  videoBytes: number;
  audioBytes: number;
  videoPackets: number;
  audioPackets: number;
}

function enqueueMuxPacket(
  state: MuxState,
  isVideo: boolean,
  chunk: IEncodedExportPacket,
  metadata?: Record<string, unknown>,
): Promise<void> {
  if (state.aborted || state.muxError !== null) return Promise.resolve();
  if (isVideo) {
    state.videoBytes += chunk.byteLength;
    state.videoPackets += 1;
  } else {
    state.audioBytes += chunk.byteLength;
    state.audioPackets += 1;
  }
  const next = state.queue.then(async () => {
    if (state.aborted || state.muxError !== null) return;
    if (isVideo) await state.output.addEncodedVideoPacket(chunk, metadata);
    else await state.output.addEncodedAudioPacket(chunk, metadata);
  });
  state.queue = next.catch((err) => {
    if (state.muxError === null) {
      state.muxError = err;
      state.onFatalError(err);
    }
  });
  return next.catch(() => undefined);
}

/**
 * Serializes concurrent video/audio packet writes onto one FIFO chain.
 * Drops late in-flight chunks immediately after `markAborted()` and wakes backpressure on error.
 */
export function createExportMuxCoordinator(
  output: IExportMuxOutput,
  onFatalError: (err: unknown) => void,
): ExportMuxCoordinator {
  const state: MuxState = {
    output,
    onFatalError,
    muxError: null,
    aborted: false,
    queue: Promise.resolve(),
    videoBytes: 0,
    audioBytes: 0,
    videoPackets: 0,
    audioPackets: 0,
  };
  return {
    onVideoChunk: (chunk, metadata) => enqueueMuxPacket(state, true, chunk, metadata),
    onAudioChunk: (chunk, metadata) => enqueueMuxPacket(state, false, chunk, metadata),
    markAborted: () => {
      state.aborted = true;
    },
    assertNoMuxError(): void {
      if (state.muxError === null) return;
      throw state.muxError instanceof ExportError
        ? state.muxError
        : new ExportError(
            "MUX_ERROR",
            state.muxError instanceof Error ? state.muxError.message : "Mux error.",
            { cause: state.muxError },
          );
    },
    awaitPending: () => state.queue,
    getVideoByteLength: () => state.videoBytes,
    getAudioByteLength: () => state.audioBytes,
    getVideoPacketCount: () => state.videoPackets,
    getAudioPacketCount: () => state.audioPackets,
  };
}
