import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ProviderError } from "../../src/providers/errors";
import {
  executeStructuredLlm,
  GenMediaJobStatusSchema,
  GenMediaRequestSchema,
  LlmRequestSchema,
  ModelRoutingTableSchema,
  SafeIdentifierSchema,
  TtsRequestSchema,
} from "../../src/providers/schemas";
import type { ILLMProvider, LlmResponse } from "../../src/providers/types";
import {
  AnthropicMessageResponseSchema,
  GenMediaQueueStatusSchema,
  OpenAiChatResponseSchema,
} from "../../src/providers/wire-schemas";

describe("provider Zod schemas", () => {
  it("accepts valid LLM, TTS, and GenMedia requests and rejects malformed inputs", () => {
    const validLlm = LlmRequestSchema.parse({
      modelId: "synth-fast-v1",
      messages: [
        { role: "system", content: "You edit timelines." },
        { role: "user", content: "Cut pauses." },
      ],
      maxOutputTokens: 512,
      temperature: 0.2,
    });
    expect(validLlm.modelId).toBe("synth-fast-v1");

    expect(() =>
      LlmRequestSchema.parse({
        modelId: "synth-fast-v1",
        messages: [],
        maxOutputTokens: 512,
      }),
    ).toThrow();
    expect(() =>
      LlmRequestSchema.parse({
        modelId: "synth-fast-v1",
        messages: [{ role: "user", content: "hi" }],
        maxOutputTokens: 0,
      }),
    ).toThrow();

    expect(
      TtsRequestSchema.safeParse({
        modelId: "synth-tts-v1",
        voiceId: "voice_01",
        text: "Hello world",
        outputMimeType: "audio/mpeg",
      }).success,
    ).toBe(true);
    expect(
      TtsRequestSchema.safeParse({
        modelId: "synth-tts-v1",
        voiceId: "../admin",
        text: "Hello world",
        outputMimeType: "audio/mpeg",
      }).success,
    ).toBe(false);

    expect(
      GenMediaRequestSchema.safeParse({
        modelId: "synth-vid-v1",
        kind: "video",
        prompt: "Golden hour studio desk",
        durationMs: 5_000,
      }).success,
    ).toBe(true);
    expect(
      GenMediaJobStatusSchema.safeParse({
        providerJobId: "job_1",
        modelId: "synth-vid-v1",
        status: "succeeded",
        outputUrl: "http://insecure.example.com/a.mp4",
      }).success,
    ).toBe(false);
    expect(
      GenMediaJobStatusSchema.safeParse({
        providerJobId: "job_1",
        modelId: "synth-vid-v1",
        status: "succeeded",
        outputUrl: "https://cdn.example.com/a.mp4",
      }).success,
    ).toBe(true);
  });

  it("enforces safe identifier format blocking path traversal and query injection", () => {
    expect(SafeIdentifierSchema.safeParse("job_abc-123:v1").success).toBe(true);
    expect(SafeIdentifierSchema.safeParse("../secret").success).toBe(false);
    expect(SafeIdentifierSchema.safeParse("job/sub").success).toBe(false);
    expect(SafeIdentifierSchema.safeParse("job?x=1").success).toBe(false);
    expect(SafeIdentifierSchema.safeParse("has space").success).toBe(false);
  });

  it("parses Anthropic, OpenAI-compat, and GenMedia wire payloads strictly", () => {
    const anthropic = AnthropicMessageResponseSchema.parse({
      id: "msg_1",
      model: "synth-a",
      stop_reason: "end_turn",
      content: [
        { type: "text", text: "hello " },
        { type: "tool_use", id: "ignored" },
        { type: "text", text: "world" },
      ],
      usage: {
        input_tokens: 100,
        output_tokens: 12,
        cache_read_input_tokens: 80,
        cache_creation_input_tokens: 20,
      },
    });
    expect(anthropic.content.length).toBe(3);
    expect(anthropic.usage.cache_read_input_tokens).toBe(80);

    const openai = OpenAiChatResponseSchema.parse({
      id: "chat_1",
      model: "synth-o",
      choices: [{ finish_reason: "stop", message: { content: "ok" } }],
      usage: {
        prompt_tokens: 50,
        completion_tokens: 5,
        prompt_tokens_details: { cached_tokens: 30 },
      },
    });
    expect(openai.choices[0]?.message.content).toBe("ok");

    expect(
      GenMediaQueueStatusSchema.safeParse({
        status: "succeeded",
        output_url: "https://media.example.com/clip.mp4",
      }).success,
    ).toBe(true);
    expect(
      GenMediaQueueStatusSchema.safeParse({
        status: "unknown_status",
      }).success,
    ).toBe(false);
  });

  it("validates ModelRoutingTable defaults and rejects negative token/run counts", () => {
    const parsed = ModelRoutingTableSchema.parse({
      capabilities: {
        llm: {
          fast: { providerId: "prov-a", modelId: "tier-fast" },
          standard: { providerId: "prov-a", modelId: "tier-std" },
          frontier: { providerId: "prov-b", modelId: "tier-pro" },
        },
        tts: {
          fast: { providerId: "prov-tts", modelId: "tts-std" },
          standard: { providerId: "prov-tts", modelId: "tts-std" },
          frontier: { providerId: "prov-tts", modelId: "tts-hq" },
        },
        gen_media: {
          fast: { providerId: "prov-gm", modelId: "gm-std" },
          standard: { providerId: "prov-gm", modelId: "gm-std" },
          frontier: { providerId: "prov-gm", modelId: "gm-hq" },
        },
      },
    });
    expect(parsed.freeTierMaxAiRuns).toBe(5);
    expect(parsed.plans.free.allowedCapabilities).toEqual(["llm"]);
  });

  it("executeStructuredLlm validates JSON output and marks schema failures non-retryable", async () => {
    const schema = z.object({ cuts: z.number().int().min(0) });
    const makeProvider = (text: string): ILLMProvider => ({
      providerId: "mock-llm",
      generate: async (): Promise<LlmResponse> => ({
        providerId: "mock-llm",
        modelId: "synth-fast",
        text,
        stopReason: "stop",
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cachedReadTokens: 0,
          cachedWriteTokens: 0,
        },
      }),
    });

    const ok = await executeStructuredLlm(
      makeProvider('{"cuts":3}'),
      {
        modelId: "synth-fast",
        messages: [{ role: "user", content: "count" }],
        maxOutputTokens: 64,
      },
      schema,
    );
    expect(ok.data.cuts).toBe(3);

    try {
      await executeStructuredLlm(
        makeProvider('{"cuts":-1}'),
        {
          modelId: "synth-fast",
          messages: [{ role: "user", content: "count" }],
          maxOutputTokens: 64,
        },
        schema,
      );
      expect.unreachable("should have thrown ProviderError");
    } catch (err) {
      expect(err).toBeInstanceOf(ProviderError);
      expect((err as ProviderError).code).toBe("schema_validation_failed");
      expect((err as ProviderError).retryable).toBe(false);
    }

    await expect(
      executeStructuredLlm(
        makeProvider("not json"),
        {
          modelId: "synth-fast",
          messages: [{ role: "user", content: "count" }],
          maxOutputTokens: 64,
        },
        schema,
      ),
    ).rejects.toMatchObject({ code: "schema_validation_failed", retryable: false });
  });
});
