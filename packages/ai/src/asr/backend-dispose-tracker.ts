import { settleWithin } from "./async-timeout";
import { ASR_TEARDOWN_STEP_TIMEOUT_MS, AsrError, type IParakeetBackend } from "./types";

/**
 * Tracks one in-flight `backend.dispose()` so replacement loads can never overlap a
 * still-pending disposal on the same backend. Clears only when the real promise settles.
 */
export class BackendDisposeTracker {
  private readonly backend: IParakeetBackend;
  private pending: Promise<void> | null = null;

  public constructor(backend: IParakeetBackend) {
    this.backend = backend;
  }

  /** Start `backend.dispose()`, or reuse the still-pending one. */
  public dispose(): Promise<void> {
    if (this.pending !== null) {
      return this.pending;
    }
    const promise = Promise.resolve().then(() => this.backend.dispose());
    this.pending = promise;
    const clear = (): void => {
      if (this.pending === promise) {
        this.pending = null;
      }
    };
    void promise.then(clear, clear);
    return promise;
  }

  /** Await disposal up to the host step timeout; returns false if still pending. */
  public async disposeBounded(): Promise<boolean> {
    const promise = this.dispose();
    const settled = await settleWithin(promise, ASR_TEARDOWN_STEP_TIMEOUT_MS);
    if (settled && this.pending === promise) {
      this.pending = null;
    }
    return settled;
  }

  /** Reject replacement loads while a prior backend disposal is still pending. */
  public assertIdle(): void {
    if (this.pending !== null) {
      throw new AsrError(
        "ASR_BUSY",
        "Previous ASR backend dispose is still pending; teardown Worker 7 before reloading.",
      );
    }
  }
}
