import { FLICKS_PER_SECOND, secondsToFlicks } from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import { AsrTranscriptDocumentSchema, MIN_SILENCE_PEAK_DB } from "../../src/asr/types";
import {
  CLOUD_STT_ALLOWED_HOSTS,
  convertElevenLabsAlignmentToFlicks,
  createAssemblyAiSttAdapter,
  createCloudSttAdapter,
  createElevenLabsTtsAdapter,
  createKimiSttAdapter,
  createRunPodSttAdapter,
  ELEVENLABS_ALLOWED_HOSTS,
  normalizeCloudWordsToAsrDocument,
  ProviderError,
  type ProviderFetchFn,
} from "../../src/providers";

const NO_SLEEP = async () => {};
const TEST_SHA256 = "a".repeat(64);
const TEST_API_KEY = "sk_eleven_super_secret_987654";

const encodeBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

describe("ElevenLabs TTS adapter (T-045)", () => {
  it("synthesizes audio with timestamps and converts alignment to exact int53 Flicks", async () => {
    const audioSample = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x11, 0x22]);
    const captured: { url: string; init: RequestInit }[] = [];
    const fetchFn: ProviderFetchFn = async (url, init) => {
      captured.push({ url, init });
      return Response.json({
        audio_base64: encodeBase64(audioSample),
        alignment: {
          characters: ["H", "i", " ", "y", "a"],
          character_start_times_seconds: [0.0, 0.1, 0.2, 0.35, 0.45],
          character_end_times_seconds: [0.1, 0.2, 0.35, 0.45, 0.6],
        },
      });
    };

    const adapter = createElevenLabsTtsAdapter({
      apiKey: TEST_API_KEY,
      fetchFn,
      sleepFn: NO_SLEEP,
    });

    const res = await adapter.synthesizeWithTimestamps({
      modelId: "eleven_multilingual_v2",
      voiceId: "eg_cairo_narrator_01",
      text: "Hi ya",
      outputMimeType: "audio/mpeg",
    });

    expect(captured[0]?.url).toBe(
      "https://api.elevenlabs.io/v1/text-to-speech/eg_cairo_narrator_01/with-timestamps",
    );
    expect(captured[0]?.init.redirect).toBe("error");
    const hdrs = (captured[0]?.init.headers ?? {}) as Record<string, string>;
    expect(hdrs["xi-api-key"]).toBe(TEST_API_KEY);
    expect(res.audioBytes).toEqual(audioSample);
    expect(res.alignment).toEqual([
      {
        word: "Hi",
        startFlicks: secondsToFlicks(0.0),
        endFlicks: secondsToFlicks(0.2),
      },
      {
        word: "ya",
        startFlicks: secondsToFlicks(0.35),
        endFlicks: secondsToFlicks(0.6),
      },
    ]);
    expect(res.durationFlicks).toBe(secondsToFlicks(0.6));
  });

  it("supports ITTS synthesize (binary audio), listVoices, and auditionVoice", async () => {
    const mp3Bytes = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
    const fetchFn = vi.fn<ProviderFetchFn>(async (url, init) => {
      expect(init.redirect).toBe("error");
      if (url.endsWith("/voices")) {
        return Response.json({
          voices: [
            {
              voice_id: "voice_eg_1",
              name: "Cairo Narrator",
              category: "premade",
              preview_url: "https://storage.googleapis.com/eleven/preview.mp3",
              labels: { accent: "egyptian" },
            },
            {
              voice_id: "voice_bad_preview",
              name: "Unsafe Preview",
              preview_url: "http://169.254.169.254/latest/meta-data",
              labels: {},
            },
          ],
        });
      }
      return new Response(mp3Bytes, {
        status: 200,
        headers: { "content-type": "audio/mpeg; charset=binary", "x-request-id": "req_123" },
      });
    });

    const adapter = createElevenLabsTtsAdapter({
      apiKey: TEST_API_KEY,
      defaultModelId: "tts-test-model",
      fetchFn,
      sleepFn: NO_SLEEP,
    });

    const synth = await adapter.synthesize({
      modelId: "tts-test-model",
      voiceId: "voice_eg_1",
      text: "أهلاً بكم في معجم ستوديو",
      outputMimeType: "audio/mpeg",
    });
    expect(synth.audioBytes).toEqual(mp3Bytes);
    expect(synth.providerRequestId).toBe("req_123");

    const voices = await adapter.listVoices();
    expect(voices).toHaveLength(2);
    expect(voices[0]?.previewUrl).toBe("https://storage.googleapis.com/eleven/preview.mp3");
    expect(voices[1]?.previewUrl).toBeUndefined();

    const audition = await adapter.auditionVoice({ voiceId: "voice_eg_1" });
    expect(audition.audioBytes).toEqual(mp3Bytes);

    const noDef = createElevenLabsTtsAdapter({ apiKey: TEST_API_KEY, fetchFn, sleepFn: NO_SLEEP });
    await expect(noDef.auditionVoice({ voiceId: "voice_eg_1" })).rejects.toMatchObject({
      code: "invalid_request",
    });
  });

  it("redacts API keys in errors and blocks SSRF hosts and redirects", async () => {
    expect(ELEVENLABS_ALLOWED_HOSTS.has("api.elevenlabs.io")).toBe(true);
    expect(() =>
      createElevenLabsTtsAdapter({
        apiKey: TEST_API_KEY,
        baseUrl: "https://127.0.0.1/v1",
      }),
    ).toThrow(ProviderError);

    expect(() =>
      createElevenLabsTtsAdapter({
        apiKey: TEST_API_KEY,
        baseUrl: "https://evil.example.com/v1",
      }),
    ).toThrow(ProviderError);

    const leakFetch: ProviderFetchFn = async () =>
      new Response(`Unauthorized for key ${TEST_API_KEY}`, { status: 401 });
    const adapter = createElevenLabsTtsAdapter({
      apiKey: TEST_API_KEY,
      fetchFn: leakFetch,
      sleepFn: NO_SLEEP,
    });

    await expect(
      adapter.synthesize({
        modelId: "eleven_multilingual_v2",
        voiceId: "voice_1",
        text: "hello",
        outputMimeType: "audio/mpeg",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof ProviderError &&
        err.code === "auth_failed" &&
        !err.message.includes(TEST_API_KEY) &&
        !(err.details ?? "").includes(TEST_API_KEY)
      );
    });

    const redirectAdapter = createElevenLabsTtsAdapter({
      apiKey: TEST_API_KEY,
      fetchFn: async () =>
        new Response(null, { status: 302, headers: { location: "https://169.254.169.254/" } }),
      sleepFn: NO_SLEEP,
    });
    await expect(redirectAdapter.listVoices()).rejects.toMatchObject({
      code: "http_error",
      retryable: false,
    });
  });

  it("convertElevenLabsAlignmentToFlicks handles overlapping or zero-length chars monotonically", () => {
    const converted = convertElevenLabsAlignmentToFlicks({
      characters: ["A", "B", " ", "C"],
      character_start_times_seconds: [0.5, 0.5, 0.5, 1.0],
      character_end_times_seconds: [0.5, 0.6, 0.9, 1.25],
    });
    expect(converted.words).toHaveLength(2);
    expect(converted.words[0]?.word).toBe("AB");
    expect(converted.words[0]?.startFlicks).toBe(secondsToFlicks(0.5));
    expect(converted.words[0]?.endFlicks).toBeGreaterThan(converted.words[0]?.startFlicks ?? 0);
    expect(converted.words[1]?.startFlicks).toBeGreaterThanOrEqual(
      converted.words[0]?.endFlicks ?? 0,
    );
    expect(converted.durationFlicks).toBe(secondsToFlicks(1.25));
  });
});

describe("Multi-provider Cloud STT adapters & canonical Flicks normalization (T-045)", () => {
  it("normalizes words and silences into valid AsrTranscriptDocument with exact Flicks & finite peakDb", () => {
    const doc = normalizeCloudWordsToAsrDocument({
      assetSha256: TEST_SHA256,
      modelId: "assemblyai-universal-2",
      modelVersion: "v2",
      durationSec: 3.5,
      words: [
        { text: "مرحبا", startMs: 0, endMs: 500, confidenceNorm: 0.96, speakerId: "spk_a" },
        { text: "بالعالم", startMs: 1_200, endMs: 1_800, confidenceNorm: 0.91, speakerId: "spk_a" },
      ],
      silences: [
        { startMs: 500, endMs: 1_200, peakDb: Number.NEGATIVE_INFINITY },
        { startMs: 1_800, endMs: 3_500, peakDb: -54.2 },
      ],
    });

    const parsed = AsrTranscriptDocumentSchema.safeParse(doc);
    expect(parsed.success).toBe(true);
    expect(doc.schemaVersion).toBe(1);
    expect(doc.sampleRateHz).toBe(16_000);
    expect(doc.durationFlicks).toBe(secondsToFlicks(3.5));
    expect(doc.words[0]?.startFlicks).toBe(0);
    expect(doc.words[0]?.endFlicks).toBe(FLICKS_PER_SECOND / 2);
    expect(doc.words[1]?.startFlicks).toBe(secondsToFlicks(1.2));
    expect(doc.silences[0]?.peakDb).toBe(MIN_SILENCE_PEAK_DB);
    expect(Number.isFinite(doc.silences[0]?.peakDb)).toBe(true);
  });

  it("AssemblyAI adapter submits, polls, cancels, and emits AsrTranscriptDocument", async () => {
    const fetchFn = vi.fn<ProviderFetchFn>(async (_url, init) => {
      expect(init.redirect).toBe("error");
      if (init.method === "POST") {
        return Response.json({ id: "aai_job_1", status: "queued" });
      }
      if (init.method === "GET") {
        return Response.json({
          id: "aai_job_1",
          status: "completed",
          audio_duration: 2.0,
          words: [
            { text: "Salam", start: 100, end: 600, confidence: 0.98, speaker: "A" },
            { text: "Muejam", start: 1_100, end: 1_750, confidence: 0.95, speaker: "A" },
          ],
        });
      }
      return Response.json({ id: "aai_job_1", status: "deleted" });
    });

    const adapter = createAssemblyAiSttAdapter({
      apiKey: "aai_secret_key_123",
      fetchFn,
      sleepFn: NO_SLEEP,
    });

    const submit = await adapter.submitJob({
      audioUrl: "https://media.example.com/audio.mp3",
      assetSha256: TEST_SHA256,
      language: "ar",
      webhookUrl: "https://studio.muejam.com/api/transcript/webhook",
    });
    expect(submit).toEqual({
      provider: "assemblyai",
      providerJobId: "aai_job_1",
      status: "queued",
    });

    const status = await adapter.getJobStatus("aai_job_1", TEST_SHA256);
    expect(status.status).toBe("completed");
    expect(AsrTranscriptDocumentSchema.safeParse(status.document).success).toBe(true);
    expect(status.document?.words).toHaveLength(2);
    expect(status.document?.silences.length).toBeGreaterThanOrEqual(1);
    expect(status.document?.silences[0]?.peakDb).toBeGreaterThanOrEqual(MIN_SILENCE_PEAK_DB);

    await adapter.cancelJob("aai_job_1");
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("RunPod and Kimi adapters normalize outputs to identical AsrTranscriptDocument schema", async () => {
    const runpodFetch: ProviderFetchFn = async (_url, init) => {
      expect(init.redirect).toBe("error");
      if (init.method === "POST") {
        return Response.json({ id: "rp_job_9", status: "IN_QUEUE" });
      }
      return Response.json({
        id: "rp_job_9",
        status: "COMPLETED",
        output: {
          duration_sec: 1.5,
          words: [
            { word: "Yalla", start: 0.0, end: 0.4, probability: 0.92 },
            { word: "Studio", start: 0.9, end: 1.4, probability: 0.97 },
          ],
        },
      });
    };
    const runpod = createRunPodSttAdapter({
      apiKey: "rp_secret_key_456",
      endpointId: "parakeet-eg-v1",
      fetchFn: runpodFetch,
      sleepFn: NO_SLEEP,
    });
    const rpSubmit = await runpod.submitJob({
      audioUrl: "https://media.example.com/clip.wav",
      assetSha256: TEST_SHA256,
    });
    expect(rpSubmit.status).toBe("queued");
    const rpStatus = await runpod.getJobStatus("rp_job_9", TEST_SHA256);
    expect(rpStatus.status).toBe("completed");
    expect(AsrTranscriptDocumentSchema.safeParse(rpStatus.document).success).toBe(true);

    const kimiFetch: ProviderFetchFn = async (_url, init) => {
      expect(init.redirect).toBe("error");
      return Response.json({
        id: "kimi_job_3",
        status: "completed",
        duration: 2.0,
        words: [
          { word: "Kimi", start: 0.25, end: 0.75 },
          { word: "ASR", start: 1.25, end: 1.75 },
        ],
      });
    };
    const kimi = createKimiSttAdapter({
      apiKey: "sk-kimi-secret-789",
      fetchFn: kimiFetch,
      sleepFn: NO_SLEEP,
    });
    const kimiSubmit = await kimi.submitJob({
      audioUrl: "https://media.example.com/kimi.mp3",
      assetSha256: TEST_SHA256,
    });
    expect(kimiSubmit.status).toBe("completed");
    expect(AsrTranscriptDocumentSchema.safeParse(kimiSubmit.document).success).toBe(true);
    expect(kimiSubmit.document?.words[0]?.startFlicks).toBe(secondsToFlicks(0.25));
  });

  it("enforces host allowlists, blocks SSRF audioUrl/baseUrl, and redacts API keys", async () => {
    expect(CLOUD_STT_ALLOWED_HOSTS.assemblyai.has("api.assemblyai.com")).toBe(true);
    expect(CLOUD_STT_ALLOWED_HOSTS.runpod.has("api.runpod.ai")).toBe(true);
    expect(CLOUD_STT_ALLOWED_HOSTS.kimi.has("api.moonshot.ai")).toBe(true);

    expect(() =>
      createCloudSttAdapter({
        provider: "assemblyai",
        apiKey: "secret",
        baseUrl: "https://evil.attacker.com/v2",
      }),
    ).toThrow(ProviderError);

    const secret = "sk-kimi-ultra-secret-000";
    const adapter = createKimiSttAdapter({
      apiKey: secret,
      fetchFn: async () => new Response(`denied ${secret}`, { status: 403 }),
      sleepFn: NO_SLEEP,
    });

    await expect(
      adapter.submitJob({
        audioUrl: "http://127.0.0.1:8080/internal.wav",
        assetSha256: TEST_SHA256,
      }),
    ).rejects.toMatchObject({ code: "invalid_url" });

    const noIdReq = { audioUrl: "https://media.example.com/a.mp3", assetSha256: TEST_SHA256 };
    await expect(adapter.submitJob(noIdReq)).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ProviderError &&
        err.code === "auth_failed" &&
        !err.message.includes(secret) &&
        !(err.details ?? "").includes(secret),
    );
    const noIdAai = createAssemblyAiSttAdapter({
      apiKey: "aai_secret",
      fetchFn: async () => Response.json({ status: "queued" }),
      sleepFn: NO_SLEEP,
    });
    await expect(noIdAai.submitJob(noIdReq)).rejects.toMatchObject({
      code: "schema_validation_failed",
    });
    const noIdRp = createRunPodSttAdapter({
      apiKey: "rp_secret",
      fetchFn: async () => Response.json({ status: "IN_QUEUE" }),
      sleepFn: NO_SLEEP,
    });
    await expect(noIdRp.submitJob(noIdReq)).rejects.toMatchObject({
      code: "schema_validation_failed",
    });
  });
});
