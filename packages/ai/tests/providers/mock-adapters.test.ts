import { describe, expect, it } from "vitest";
import { ProviderError } from "../../src/providers/errors";
import {
  createMockGenMediaAdapter,
  createMockLlmAdapter,
  createMockTtsAdapter,
} from "../../src/providers/mock-adapters";

const NO_SLEEP = async () => {};

describe("deterministic mock adapters", () => {
  it("MockLLM validates Zod outputs, records calls, and recovers via bounded retries", async () => {
    const mock = createMockLlmAdapter({
      providerId: "mock-llm",
      retryPolicy: { maxRetries: 2, baseDelayMs: 1, maxDelayMs: 10 },
      sleepFn: NO_SLEEP,
      responses: [
        new ProviderError({
          code: "rate_limited",
          providerId: "mock-llm",
          retryable: true,
          statusCode: 429,
          message: "slow down",
        }),
        {
          providerId: "mock-llm",
          modelId: "fast-v1",
          text: '{"ok":true}',
          stopReason: "stop",
          usage: {
            inputTokens: 12,
            outputTokens: 6,
            cachedReadTokens: 4,
            cachedWriteTokens: 0,
          },
        },
      ],
    });

    const res = await mock.generate({
      modelId: "fast-v1",
      maxOutputTokens: 128,
      messages: [{ role: "user", content: "plan cut" }],
    });
    expect(res.text).toBe('{"ok":true}');
    expect(mock.getCalls().length).toBe(2);

    const badMock = createMockLlmAdapter({
      providerId: "mock-llm",
      responses: [
        {
          providerId: "mock-llm",
          modelId: "fast-v1",
          text: "x",
          stopReason: "stop",
          usage: {
            inputTokens: -5,
            outputTokens: 1,
            cachedReadTokens: 0,
            cachedWriteTokens: 0,
          },
        },
      ],
    });
    await expect(
      badMock.generate({
        modelId: "fast-v1",
        maxOutputTokens: 16,
        messages: [{ role: "user", content: "hi" }],
      }),
    ).rejects.toMatchObject({ code: "schema_validation_failed", retryable: false });
  });

  it("MockTTS and MockGenMedia validate contracts and record invocations", async () => {
    const tts = createMockTtsAdapter({
      providerId: "mock-tts",
      responses: [
        {
          providerId: "mock-tts",
          modelId: "tts-1",
          audioBytes: new Uint8Array([1, 2, 3, 4]),
          mimeType: "audio/wav",
          sampleRateHz: 48_000,
          charactersProcessed: 5,
        },
      ],
    });
    const audio = await tts.synthesize({
      modelId: "tts-1",
      voiceId: "narrator_1",
      text: "Hello",
      outputMimeType: "audio/wav",
    });
    expect(audio.sampleRateHz).toBe(48_000);
    expect(tts.getCalls().length).toBe(1);

    const gen = createMockGenMediaAdapter({
      providerId: "mock-gm",
      submissions: [{ providerJobId: "job_1", modelId: "gm-1", status: "queued" }],
      statuses: [
        {
          providerJobId: "job_1",
          modelId: "gm-1",
          status: "succeeded",
          outputUrl: "https://cdn.example.com/out.mp4",
          outputMimeType: "video/mp4",
          durationMs: 5_000,
        },
      ],
    });
    const sub = await gen.submitJob({ modelId: "gm-1", kind: "video", prompt: "sunset" });
    const status = await gen.getJobStatus(sub.providerJobId, "gm-1");
    await gen.cancelJob(sub.providerJobId, "gm-1");
    expect(status.status).toBe("succeeded");
    expect(gen.getCalls().length).toBe(3);
  });
});
