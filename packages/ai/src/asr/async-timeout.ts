/**
 * Await `promise` for at most `timeoutMs`; returns `true` if it settled in time, `false` on timeout.
 * Never rejects, and always clears its timer so no teardown-path handles leak.
 */
export async function settleWithin(promise: Promise<unknown>, timeoutMs: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise.then(
        () => true,
        () => true,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

/** Wait for all promises to settle, bounded by `timeoutMs`; never rejects. */
export async function settleAllWithin(
  promises: readonly Promise<unknown>[],
  timeoutMs: number,
): Promise<void> {
  if (promises.length === 0) {
    return;
  }
  await settleWithin(Promise.allSettled(promises), timeoutMs);
}
