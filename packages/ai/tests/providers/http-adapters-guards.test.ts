import { describe, expect, it } from "vitest";
import { createHttpGenMediaAdapter } from "../../src/providers/http-gen-media";
import { createOpenAiCompatLlmAdapter } from "../../src/providers/http-llm";
import { createHttpTtsAdapter } from "../../src/providers/http-tts";

describe("HTTP adapter transport & edge-case guards", () => {
  it("cancels oversized non-2xx streams, redacts boundary secrets, and times out stalled bodies", async () => {
    const secret = "SECRET_BOUNDARY_KEY_987654";
    let pulledChunks = 0;
    const hugeErrStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulledChunks += 1;
        if (pulledChunks === 1) {
          controller.enqueue(new TextEncoder().encode("x".repeat(505) + secret));
        } else {
          controller.enqueue(new TextEncoder().encode("y".repeat(4_096)));
        }
      },
    });
    const errAdapter = createOpenAiCompatLlmAdapter({
      providerId: "oai-test",
      baseUrl: "https://gateway.example.com",
      apiKey: secret,
      retryPolicy: { maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
      fetchFn: async () => new Response(hugeErrStream, { status: 400 }),
    });
    await expect(
      errAdapter.generate({
        modelId: "m1",
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({
      code: "http_error",
      statusCode: 400,
      details: expect.not.stringContaining("SECRET_BOUNDARY"),
    });
    expect(pulledChunks).toBeLessThan(5);

    const stalledAdapter = createOpenAiCompatLlmAdapter({
      providerId: "oai-test",
      baseUrl: "https://gateway.example.com",
      apiKey: "KEY",
      timeoutMs: 120,
      retryPolicy: { maxRetries: 0, baseDelayMs: 0, maxDelayMs: 0 },
      fetchFn: async () =>
        new Response(new ReadableStream<Uint8Array>({ start() {} }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    await expect(
      stalledAdapter.generate({
        modelId: "m1",
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "timeout", retryable: true });
  });

  it("rejects 0-byte TTS bodies, omits blank x-request-id, and redacts GenMedia error text", async () => {
    const emptyTts = createHttpTtsAdapter({
      providerId: "tts-test",
      baseUrl: "https://tts.example.com",
      apiKey: "TTS_KEY",
      fetchFn: async () =>
        new Response(new Uint8Array(0), {
          status: 200,
          headers: { "content-type": "audio/mpeg", "x-request-id": "   " },
        }),
    });
    await expect(
      emptyTts.synthesize({
        modelId: "tts-1",
        voiceId: "v1",
        text: "Hi",
        outputMimeType: "audio/mpeg",
      }),
    ).rejects.toMatchObject({ code: "schema_validation_failed", retryable: false });

    const blankIdTts = createHttpTtsAdapter({
      providerId: "tts-test",
      baseUrl: "https://tts.example.com",
      apiKey: "TTS_KEY",
      fetchFn: async () =>
        new Response(new Uint8Array([1, 2]), {
          status: 200,
          headers: { "content-type": "audio/mpeg", "x-request-id": "   " },
        }),
    });
    const okTts = await blankIdTts.synthesize({
      modelId: "tts-1",
      voiceId: "v1",
      text: "Hi",
      outputMimeType: "audio/mpeg",
    });
    expect(okTts.providerRequestId).toBeUndefined();

    const gm = createHttpGenMediaAdapter({
      providerId: "gm-test",
      baseUrl: "https://gen.example.com",
      apiKey: "GM_KEY_LEAK",
      fetchFn: async () =>
        new Response(JSON.stringify({ status: "failed", error: "denied GM_KEY_LEAK" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    });
    const failed = await gm.getJobStatus("job_1", "gm-1");
    expect(failed.failureReason).not.toContain("GM_KEY_LEAK");
    expect(failed.failureReason).toContain("[REDACTED]");
  });
});
