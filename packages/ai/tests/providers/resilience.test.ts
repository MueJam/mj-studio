import { describe, expect, it, vi } from "vitest";
import { ProviderError, redactSecrets } from "../../src/providers/errors";
import {
  executeWithRetry,
  normalizeContentType,
  parseRetryAfterMs,
  readBoundedBytes,
  readBoundedJson,
  validateProviderUrl,
} from "../../src/providers/resilience";

describe("provider resilience & egress guards", () => {
  it("validates HTTPS URLs, strips trailing dots, and blocks local/IP/disallowed hosts", () => {
    const allowed = new Set(["api.example.com"]);
    const ok = validateProviderUrl("https://api.example.com./v1/messages", "prov", allowed);
    expect(ok.hostname).toBe("api.example.com.");

    const rejected = [
      "http://api.example.com/v1",
      "https://user:pass@api.example.com/v1",
      "https://127.0.0.1/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://2130706433/v1",
      "https://0x7f000001/v1",
      "https://localhost/v1",
      "https://sub.localhost/v1",
      "https://service.local/v1",
      "https://db.internal/v1",
      "https://evil.example.org/v1",
      "not-a-url",
    ];
    for (const url of rejected) {
      expect(() => validateProviderUrl(url, "prov", allowed), url).toThrow(ProviderError);
    }
  });

  it("strips Content-Type parameters cleanly", () => {
    expect(normalizeContentType("audio/mpeg; charset=binary")).toBe("audio/mpeg");
    expect(normalizeContentType(" Audio/WAV ; codecs=1 ")).toBe("audio/wav");
    expect(normalizeContentType(null)).toBeNull();
  });

  it("redacts bearer tokens, vendor prefixes, URL query keys, and extra secrets", () => {
    const raw =
      "err Authorization: Bearer abcdef123456 sk-live-secret999 ghp_abc123456 ?key=myval MY_EXACT_KEY";
    const cleaned = redactSecrets(raw, ["MY_EXACT_KEY"]);
    expect(cleaned).not.toContain("abcdef123456");
    expect(cleaned).not.toContain("sk-live-secret999");
    expect(cleaned).not.toContain("ghp_abc123456");
    expect(cleaned).not.toContain("myval");
    expect(cleaned).not.toContain("MY_EXACT_KEY");
  });

  it("parses Retry-After seconds and HTTP-date without clamping so callers can fail fast", () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(parseRetryAfterMs("3600", now)).toBe(3_600_000);
    expect(parseRetryAfterMs("Thu, 01 Jan 2026 00:00:05 GMT", now)).toBe(5_000);
    expect(parseRetryAfterMs("invalid", now)).toBeUndefined();
    expect(parseRetryAfterMs("Thu, 01 Jan 2020 00:00:00 GMT", now)).toBe(0);
  });

  it("enforces bounded retry attempts, fail-fast on long Retry-After, and non-idempotent submit guard", async () => {
    const sleeps: number[] = [];
    const sleepFn = vi.fn(async (ms: number) => {
      sleeps.push(ms);
    });

    // Hard cap MAX_RETRY_ATTEMPTS_CAP = 4 => max 5 total attempts even when maxRetries: 99.
    let attempts = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          attempts += 1;
          throw new ProviderError({
            code: "http_error",
            providerId: "prov",
            retryable: true,
            statusCode: 500,
            message: "boom",
          });
        },
        {
          retryPolicy: { maxRetries: 99, baseDelayMs: 10, maxDelayMs: 100 },
          sleepFn,
          randomFn: () => 0,
        },
      ),
    ).rejects.toMatchObject({ code: "http_error", statusCode: 500 });
    expect(attempts).toBe(5);
    expect(sleeps.length).toBe(4);

    // Fail fast when Retry-After > maxDelayMs.
    let rateAttempts = 0;
    sleeps.length = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          rateAttempts += 1;
          throw new ProviderError({
            code: "rate_limited",
            providerId: "prov",
            retryable: true,
            statusCode: 429,
            retryAfterMs: 3_600_000,
            message: "rate limited",
          });
        },
        {
          retryPolicy: { maxRetries: 3, baseDelayMs: 10, maxDelayMs: 1_000 },
          sleepFn,
          randomFn: () => 0,
        },
      ),
    ).rejects.toMatchObject({ code: "rate_limited", retryAfterMs: 3_600_000, retryable: true });
    expect(rateAttempts).toBe(1);
    expect(sleeps.length).toBe(0);

    // submit_without_key does NOT retry timeout, 502, or 504 — ONLY 429 and 503.
    let timeoutAttempts = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          timeoutAttempts += 1;
          throw new ProviderError({
            code: "timeout",
            providerId: "prov",
            retryable: true,
            message: "timed out",
          });
        },
        {
          retryPolicy: { maxRetries: 2, baseDelayMs: 10, maxDelayMs: 100 },
          retryMode: "submit_without_key",
          sleepFn,
          randomFn: () => 0,
        },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(timeoutAttempts).toBe(1);

    let submit503Attempts = 0;
    const recovered = await executeWithRetry(
      "prov",
      async () => {
        submit503Attempts += 1;
        if (submit503Attempts === 1) {
          throw new ProviderError({
            code: "http_error",
            providerId: "prov",
            retryable: true,
            statusCode: 503,
            message: "unavailable",
          });
        }
        return "ok";
      },
      {
        retryPolicy: { maxRetries: 2, baseDelayMs: 10, maxDelayMs: 100 },
        retryMode: "submit_without_key",
        sleepFn,
        randomFn: () => 0,
      },
    );
    expect(recovered).toBe("ok");
    expect(submit503Attempts).toBe(2);

    // Non-retryable 400 and AbortError never retry.
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    let abortAttempts = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          abortAttempts += 1;
          throw new Error("should not retry");
        },
        {
          retryPolicy: { maxRetries: 3, baseDelayMs: 10, maxDelayMs: 100 },
          callerSignal: abortCtrl.signal,
          sleepFn,
        },
      ),
    ).rejects.toMatchObject({ code: "aborted", retryable: false });
    expect(abortAttempts).toBe(0);
  });

  it("caps streamed response bytes even when Content-Length is missing or spoofed", async () => {
    const chunk = new Uint8Array(64).fill(65);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const res = new Response(stream, { headers: { "content-length": "10" } });
    await expect(readBoundedBytes(res, 100, "prov")).rejects.toMatchObject({
      code: "response_too_large",
      retryable: false,
    });

    const jsonRes = new Response(JSON.stringify({ ok: true }));
    await expect(readBoundedJson(jsonRes, 100, "prov")).resolves.toEqual({ ok: true });
  });

  it("preserves explicit 0 ms retry delays and handles NaN maxRetries cleanly", async () => {
    const delays: number[] = [];
    let calls = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          calls += 1;
          throw new ProviderError({
            code: "http_error",
            providerId: "prov",
            retryable: true,
            statusCode: 500,
            message: "fail",
          });
        },
        {
          retryPolicy: { maxRetries: 2, baseDelayMs: 0, maxDelayMs: 0 },
          sleepFn: async (ms) => {
            delays.push(ms);
          },
          randomFn: () => 1,
        },
      ),
    ).rejects.toMatchObject({ code: "http_error", statusCode: 500 });
    expect(calls).toBe(3);
    expect(delays).toEqual([]);

    let nanCalls = 0;
    await expect(
      executeWithRetry(
        "prov",
        async () => {
          nanCalls += 1;
          throw new ProviderError({
            code: "http_error",
            providerId: "prov",
            retryable: true,
            statusCode: 500,
            message: "fail",
          });
        },
        {
          retryPolicy: { maxRetries: Number.NaN, baseDelayMs: 10, maxDelayMs: 100 },
        },
      ),
    ).rejects.toMatchObject({ code: "http_error", statusCode: 500 });
    expect(nanCalls).toBe(1);
  });
});
