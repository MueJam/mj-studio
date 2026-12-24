import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createDeepInfraMediaAdapter } from "../../src/providers/deepinfra-media";
import { createDeepSeekLlmAdapter } from "../../src/providers/deepseek-llm";
import { createPixabayStockAdapter } from "../../src/providers/pixabay-stock";
import { createSfxMintAdapter } from "../../src/providers/sfx-mint";

const TEST_SECRET = "test-secret-key-abc123";

function makeRedirectFetch(): typeof fetch {
  return async () =>
    new Response(null, { status: 302, headers: { location: "https://evil.test/" } });
}

describe("Studio Web-standard provider adapters (T-047)", () => {
  it("pixabay-stock returns typed candidates, blocks SSRF/redirects, and redacts API key", async () => {
    let seenUrl = "";
    const adapter = createPixabayStockAdapter({
      apiKey: TEST_SECRET,
      fetchFn: async (url, init) => {
        expect(init.redirect).toBe("error");
        seenUrl = url;
        if (url.includes("/videos/")) {
          return Response.json({
            hits: [
              {
                id: 77,
                tags: "desert, sunset",
                duration: 12,
                user: "creator",
                videos: {
                  large: {
                    url: "https://cdn.pixabay.com/video/77.mp4",
                    width: 1920,
                    height: 1080,
                    thumbnail: "https://cdn.pixabay.com/thumb/77.jpg",
                  },
                },
              },
            ],
          });
        }
        return Response.json({
          hits: [
            {
              id: 42,
              tags: "calligraphy, ink",
              previewURL: "https://cdn.pixabay.com/preview/42.jpg",
              largeImageURL: "https://cdn.pixabay.com/large/42.jpg",
              imageWidth: 1280,
              imageHeight: 720,
              user: "artist",
            },
            {
              // Untrusted host must be filtered out silently.
              id: 99,
              previewURL: "http://127.0.0.1/evil.jpg",
              largeImageURL: "https://evil.example/evil.jpg",
            },
          ],
        });
      },
    });

    const images = await adapter.search({ query: "calligraphy", kind: "image", perPage: 6 });
    expect(seenUrl).toContain("https://pixabay.com/api/");
    expect(images).toHaveLength(1);
    expect(images[0]).toMatchObject({
      id: "pixabay-img-42",
      provider: "pixabay",
      kind: "image",
      widthPx: 1280,
      heightPx: 720,
      tags: ["calligraphy", "ink"],
    });

    const videos = await adapter.search({ query: "desert", kind: "video" });
    expect(videos).toHaveLength(1);
    expect(videos[0]).toMatchObject({
      id: "pixabay-vid-77",
      kind: "video",
      durationSec: 12,
    });

    expect(() =>
      createPixabayStockAdapter({ apiKey: TEST_SECRET, baseUrl: "http://127.0.0.1/api" }),
    ).toThrowError(expect.objectContaining({ code: "invalid_url" }));

    expect(() =>
      createPixabayStockAdapter({ apiKey: TEST_SECRET, baseUrl: "https://evil.example/api" }),
    ).toThrowError(expect.objectContaining({ code: "invalid_url" }));

    const redirectAdapter = createPixabayStockAdapter({
      apiKey: TEST_SECRET,
      fetchFn: makeRedirectFetch(),
    });
    await expect(redirectAdapter.search({ query: "sky" })).rejects.toMatchObject({
      code: "http_error",
      statusCode: 302,
    });

    const leakAdapter = createPixabayStockAdapter({
      apiKey: TEST_SECRET,
      fetchFn: async () => new Response(`bad key=${TEST_SECRET}`, { status: 401 }),
    });
    try {
      await leakAdapter.search({ query: "sky" });
      expect.unreachable();
    } catch (err) {
      expect(String(err)).not.toContain(TEST_SECRET);
      expect((err as { details?: string }).details ?? "").not.toContain(TEST_SECRET);
    }
  });

  it("sfx-mint returns bounded audio bytes, enforces redirect/host blocks, and redacts keys", async () => {
    const adapter = createSfxMintAdapter({
      apiKey: TEST_SECRET,
      baseUrl: "https://api.elevenlabs.io/v1",
      defaultModelId: "configured-sfx-model-v1",
      fetchFn: async (url, init) => {
        expect(url).toBe("https://api.elevenlabs.io/v1/sound-generation");
        expect(init.redirect).toBe("error");
        const body = JSON.parse(String(init.body)) as { model_id: string; text: string };
        expect(body.model_id).toBe("configured-sfx-model-v1");
        expect(body.text).toBe("soft whoosh");
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "audio/mpeg; charset=binary", "x-request-id": "sfx-req-1" },
        });
      },
    });

    const res = await adapter.mint({ prompt: "soft whoosh", durationMs: 2_000 });
    expect(res.mimeType).toBe("audio/mpeg");
    expect(res.audioBytes.byteLength).toBe(4);
    expect(res.providerRequestId).toBe("sfx-req-1");

    expect(() =>
      createSfxMintAdapter({
        apiKey: TEST_SECRET,
        baseUrl: "https://169.254.169.254/v1",
        defaultModelId: "configured-sfx-model-v1",
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_url" }));

    const redirectAdapter = createSfxMintAdapter({
      apiKey: TEST_SECRET,
      baseUrl: "https://api.elevenlabs.io/v1",
      defaultModelId: "configured-sfx-model-v1",
      fetchFn: makeRedirectFetch(),
    });
    await expect(redirectAdapter.mint({ prompt: "boom" })).rejects.toMatchObject({
      code: "http_error",
      statusCode: 302,
    });

    const leakAdapter = createSfxMintAdapter({
      apiKey: TEST_SECRET,
      baseUrl: "https://api.elevenlabs.io/v1",
      defaultModelId: "configured-sfx-model-v1",
      fetchFn: async () => new Response(`Authorization failed: ${TEST_SECRET}`, { status: 403 }),
    });
    await expect(leakAdapter.mint({ prompt: "boom" })).rejects.toSatisfy((err: unknown) => {
      const e = err as { message: string; details?: string };
      return !e.message.includes(TEST_SECRET) && !(e.details ?? "").includes(TEST_SECRET);
    });
  });

  it("deepseek-llm implements ILLMProvider with runtime modelId, redirect guard, and redaction", async () => {
    const adapter = createDeepSeekLlmAdapter({
      apiKey: TEST_SECRET,
      defaultModelId: "runtime-chat-model",
      fetchFn: async (url, init) => {
        expect(url).toBe("https://api.deepseek.com/v1/chat/completions");
        expect(init.redirect).toBe("error");
        const body = JSON.parse(String(init.body)) as { model: string };
        expect(body.model).toBe("runtime-chat-model");
        return Response.json({
          id: "chat-1",
          model: "runtime-chat-model",
          choices: [{ message: { role: "assistant", content: "hello" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        });
      },
    });

    const out = await adapter.generate({
      modelId: "",
      messages: [{ role: "user", content: "hi" }],
      maxOutputTokens: 128,
    });
    expect(out.text).toBe("hello");
    expect(out.modelId).toBe("runtime-chat-model");
    expect(out.usage.inputTokens).toBe(10);

    expect(() =>
      createDeepSeekLlmAdapter({
        apiKey: TEST_SECRET,
        defaultModelId: "runtime-chat-model",
        baseUrl: "https://untrusted.example",
      }),
    ).toThrowError(expect.objectContaining({ code: "invalid_url" }));
  });

  it("deepinfra-media submits image jobs, supports vision analysis, and blocks SSRF", async () => {
    const adapter = createDeepInfraMediaAdapter({
      apiKey: TEST_SECRET,
      defaultModelId: "runtime-image-model",
      defaultVisionModelId: "runtime-vision-model",
      allowedOutputHosts: new Set(["cdn.deepinfra.com"]),
      fetchFn: async (url, init) => {
        expect(init.redirect).toBe("error");
        if (url.endsWith("/images/generations")) {
          return Response.json({
            id: "img-job-1",
            data: [{ url: "https://cdn.deepinfra.com/out/1.png" }],
          });
        }
        return Response.json({
          id: "vis-1",
          model: "runtime-vision-model",
          choices: [{ message: { content: "A geometric calligraphy banner" } }],
        });
      },
    });

    const sub = await adapter.submitJob({
      modelId: "",
      kind: "image",
      prompt: "Arabic geometric pattern",
      aspectRatio: "16:9",
    });
    expect(sub.providerJobId).toBe("img-job-1");
    const status = await adapter.getJobStatus(sub.providerJobId, sub.modelId);
    expect(status.status).toBe("succeeded");
    expect(status.outputUrl).toBe("https://cdn.deepinfra.com/out/1.png");

    const vision = await adapter.analyzeImage({
      prompt: "Describe this frame",
      imageUrl: "https://cdn.deepinfra.com/out/1.png",
    });
    expect(vision.text).toBe("A geometric calligraphy banner");

    await expect(
      adapter.analyzeImage({
        prompt: "Describe",
        imageUrl: "http://127.0.0.1/private.png",
      }),
    ).rejects.toMatchObject({ code: "invalid_url" });
  });

  it("new provider files contain zero hardcoded vendor model prefixes and zero node: imports", () => {
    const dir = join(import.meta.dirname, "../../src/providers");
    const banned = /\b(claude-|gpt-|deepseek-|eleven_|kling-|veo-|runway-|gemini-)/i;
    for (const file of [
      "pixabay-stock.ts",
      "sfx-mint.ts",
      "deepseek-llm.ts",
      "deepinfra-media.ts",
    ]) {
      const content = readFileSync(join(dir, file), "utf8");
      expect(banned.test(content), `Banned vendor prefix in ${file}`).toBe(false);
      expect(content.includes("node:"), `node: import in ${file}`).toBe(false);
    }
  });
});
