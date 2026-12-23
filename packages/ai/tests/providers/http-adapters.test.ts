import { describe, expect, it, vi } from "vitest";
import { createHttpGenMediaAdapter } from "../../src/providers/http-gen-media";
import {
  createAnthropicLlmAdapter,
  createOpenAiCompatLlmAdapter,
} from "../../src/providers/http-llm";
import { createHttpTtsAdapter } from "../../src/providers/http-tts";
import type { ProviderFetchFn } from "../../src/providers/types";

const NO_SLEEP = async () => {};

describe("stateless HTTP provider adapters", () => {
  it("Anthropic adapter extracts system messages with cache_control, concatenates blocks, and redacts secrets", async () => {
    const captured: { url: string; init: RequestInit }[] = [];
    const fetchFn: ProviderFetchFn = async (url, init) => {
      captured.push({ url, init });
      return new Response(
        JSON.stringify({
          id: "msg_42",
          model: "synth-model-a",
          stop_reason: "end_turn",
          content: [
            { type: "text", text: "Part 1. " },
            { type: "thinking", text: "ignored" },
            { type: "text", text: "Part 2." },
          ],
          usage: {
            input_tokens: 120,
            output_tokens: 18,
            cache_read_input_tokens: 100,
            cache_creation_input_tokens: 20,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };

    const adapter = createAnthropicLlmAdapter({
      providerId: "anthropic-test",
      baseUrl: "https://api.example.com",
      apiKey: "EXACT_ANTHROPIC_KEY_XYZ",
      fetchFn,
      sleepFn: NO_SLEEP,
    });

    const res = await adapter.generate({
      modelId: "synth-model-a",
      systemPromptCacheKey: "sdk-v1",
      maxOutputTokens: 256,
      messages: [
        { role: "system", content: "Rule 1" },
        { role: "system", content: "Rule 2" },
        { role: "user", content: "Edit clip" },
      ],
    });

    expect(res.text).toBe("Part 1. Part 2.");
    expect(res.usage.cachedReadTokens).toBe(100);
    expect(res.usage.cachedWriteTokens).toBe(20);
    expect(captured[0]?.init.redirect).toBe("manual");

    const body = JSON.parse(String(captured[0]?.init.body));
    expect(body.messages).toEqual([{ role: "user", content: "Edit clip" }]);
    expect(body.system).toEqual([
      {
        type: "text",
        text: "Rule 1\n\nRule 2",
        cache_control: { type: "ephemeral" },
      },
    ]);

    // 401 never leaks apiKey and does not retry.
    const errFetch = vi.fn<ProviderFetchFn>(
      async () => new Response("bad key EXACT_ANTHROPIC_KEY_XYZ", { status: 401 }),
    );
    const errAdapter = createAnthropicLlmAdapter({
      providerId: "anthropic-test",
      baseUrl: "https://api.example.com",
      apiKey: "EXACT_ANTHROPIC_KEY_XYZ",
      fetchFn: errFetch,
      sleepFn: NO_SLEEP,
    });
    try {
      await errAdapter.generate({
        modelId: "synth-model-a",
        maxOutputTokens: 64,
        messages: [{ role: "user", content: "hi" }],
      });
      expect.unreachable("expected 401 error");
    } catch (err) {
      expect((err as Error).message).not.toContain("EXACT_ANTHROPIC_KEY_XYZ");
      expect(errFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("OpenAI-compat adapter uses Bearer auth, redirect:manual, and maps cached tokens", async () => {
    const fetchFn = vi.fn<ProviderFetchFn>(async (_url, init) => {
      expect(init.redirect).toBe("manual");
      return new Response(
        JSON.stringify({
          id: "chat_1",
          model: "synth-model-o",
          choices: [{ finish_reason: "stop", message: { content: "done" } }],
          usage: {
            prompt_tokens: 40,
            completion_tokens: 4,
            prompt_tokens_details: { cached_tokens: 16 },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const adapter = createOpenAiCompatLlmAdapter({
      providerId: "oai-test",
      baseUrl: "https://gateway.example.com",
      apiKey: "EXACT_OAI_KEY",
      fetchFn,
      sleepFn: NO_SLEEP,
    });

    const res = await adapter.generate({
      modelId: "synth-model-o",
      maxOutputTokens: 128,
      messages: [{ role: "user", content: "summarize" }],
      jsonMode: true,
    });
    expect(res.text).toBe("done");
    expect(res.usage.cachedReadTokens).toBe(16);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("TTS adapter strips Content-Type parameters, enforces byte caps, and blocks voiceId traversal", async () => {
    const adapter = createHttpTtsAdapter({
      providerId: "tts-test",
      baseUrl: "https://tts.example.com",
      apiKey: "TTS_SECRET",
      maxAudioBytes: 32,
      sleepFn: NO_SLEEP,
      fetchFn: async (_url, init) => {
        expect(init.redirect).toBe("manual");
        return new Response(new Uint8Array(16).fill(7), {
          status: 200,
          headers: { "content-type": "audio/mpeg; charset=binary" },
        });
      },
    });

    const ok = await adapter.synthesize({
      modelId: "tts-model-1",
      voiceId: "voice_01",
      text: "Hello",
      outputMimeType: "audio/mpeg",
    });
    expect(ok.audioBytes.byteLength).toBe(16);
    expect(ok.mimeType).toBe("audio/mpeg");

    await expect(
      adapter.synthesize({
        modelId: "tts-model-1",
        voiceId: "../evil",
        text: "Hello",
        outputMimeType: "audio/mpeg",
      }),
    ).rejects.toMatchObject({ code: "invalid_request" });

    const badMime = createHttpTtsAdapter({
      providerId: "tts-test",
      baseUrl: "https://tts.example.com",
      apiKey: "TTS_SECRET",
      sleepFn: NO_SLEEP,
      fetchFn: async () =>
        new Response("<html></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        }),
    });
    await expect(
      badMime.synthesize({
        modelId: "tts-model-1",
        voiceId: "voice_01",
        text: "Hello",
        outputMimeType: "audio/mpeg",
      }),
    ).rejects.toMatchObject({ code: "invalid_content_type", retryable: false });

    const tooBig = createHttpTtsAdapter({
      providerId: "tts-test",
      baseUrl: "https://tts.example.com",
      apiKey: "TTS_SECRET",
      maxAudioBytes: 8,
      sleepFn: NO_SLEEP,
      fetchFn: async () =>
        new Response(new Uint8Array(32), {
          status: 200,
          headers: { "content-type": "audio/wav; codecs=1" },
        }),
    });
    await expect(
      tooBig.synthesize({
        modelId: "tts-model-1",
        voiceId: "voice_01",
        text: "Hello",
        outputMimeType: "audio/wav",
      }),
    ).rejects.toMatchObject({ code: "response_too_large", retryable: false });
  });

  it("GenMedia adapter guards non-idempotent submitJob retries and validates outputUrl", async () => {
    let submitCalls = 0;
    const noKeyAdapter = createHttpGenMediaAdapter({
      providerId: "gm-test",
      baseUrl: "https://gen.example.com",
      apiKey: "GM_SECRET",
      allowedOutputHosts: new Set(["cdn.example.com"]),
      retryPolicy: { maxRetries: 2, baseDelayMs: 5, maxDelayMs: 50 },
      sleepFn: NO_SLEEP,
      fetchFn: async () => {
        submitCalls += 1;
        return new Response("gateway error", { status: 502 });
      },
    });
    // Without idempotencyKey, 502 MUST NOT retry.
    await expect(
      noKeyAdapter.submitJob({
        modelId: "gm-vid-1",
        kind: "video",
        prompt: "studio",
      }),
    ).rejects.toMatchObject({ code: "http_error", statusCode: 502 });
    expect(submitCalls).toBe(1);

    // With idempotencyKey, forwards Idempotency-Key header and retries 502.
    let keyCalls = 0;
    const seenKeys: (string | null)[] = [];
    const withKeyAdapter = createHttpGenMediaAdapter({
      providerId: "gm-test",
      baseUrl: "https://gen.example.com",
      apiKey: "GM_SECRET",
      allowedOutputHosts: new Set(["cdn.example.com"]),
      retryPolicy: { maxRetries: 2, baseDelayMs: 5, maxDelayMs: 50 },
      sleepFn: NO_SLEEP,
      fetchFn: async (url, init) => {
        expect(init.redirect).toBe("manual");
        if (url.endsWith("/status/job_99")) {
          return new Response(
            JSON.stringify({
              status: "succeeded",
              output_url: "https://evil.example.org/video.mp4",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        keyCalls += 1;
        seenKeys.push(new Headers(init.headers).get("idempotency-key"));
        if (keyCalls === 1) return new Response("bad gw", { status: 502 });
        return new Response(JSON.stringify({ job_id: "job_99", status: "queued" }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const sub = await withKeyAdapter.submitJob(
      { modelId: "gm-vid-1", kind: "video", prompt: "studio" },
      { idempotencyKey: "idem-123" },
    );
    expect(sub.providerJobId).toBe("job_99");
    expect(keyCalls).toBe(2);
    expect(seenKeys).toEqual(["idem-123", "idem-123"]);

    // Disallowed output host rejected on status poll.
    await expect(withKeyAdapter.getJobStatus("job_99", "gm-vid-1")).rejects.toMatchObject({
      code: "invalid_url",
    });

    // Traversal job ID rejected.
    await expect(withKeyAdapter.getJobStatus("../job_99", "gm-vid-1")).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("rejects HTTP 3xx redirects without following them", async () => {
    const adapter = createOpenAiCompatLlmAdapter({
      providerId: "oai-test",
      baseUrl: "https://gateway.example.com",
      apiKey: "KEY",
      sleepFn: NO_SLEEP,
      fetchFn: async () =>
        new Response(null, { status: 302, headers: { location: "https://evil.example.org" } }),
    });
    await expect(
      adapter.generate({
        modelId: "synth-model-o",
        maxOutputTokens: 32,
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "http_error", statusCode: 302, retryable: false });
  });
});
