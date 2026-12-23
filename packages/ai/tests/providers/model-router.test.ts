import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GenerateIntentKind } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createModelRouter, resolveCapabilityForIntent } from "../../src/providers/model-router";

const BASE_CONFIG = {
  capabilities: {
    llm: {
      fast: { providerId: "llm-fast-prov", modelId: "tier-fast-model" },
      standard: { providerId: "llm-std-prov", modelId: "tier-std-model" },
      frontier: { providerId: "llm-pro-prov", modelId: "tier-pro-model" },
    },
    tts: {
      fast: { providerId: "tts-prov", modelId: "tts-fast-model" },
      standard: { providerId: "tts-prov", modelId: "tts-std-model" },
      frontier: { providerId: "tts-prov", modelId: "tts-hq-model" },
    },
    gen_media: {
      fast: { providerId: "gm-prov", modelId: "gm-fast-model" },
      standard: { providerId: "gm-prov", modelId: "gm-std-model" },
      frontier: { providerId: "gm-prov", modelId: "gm-hq-model" },
    },
  },
  extraAllowedModels: [{ capability: "llm", providerId: "llm-std-prov", modelId: "tier-alt-std" }],
} as const;

describe("ModelRouter (Free-tier 5-run fast gate & scoped allowlist)", () => {
  it("routes Free runs 0..4 strictly to fast tier and blocks run 5 and paid capabilities", () => {
    const router = createModelRouter(BASE_CONFIG);

    for (let used = 0; used < 5; used += 1) {
      const decision = router.resolveRoute({
        capability: "llm",
        planTier: "free",
        freeRunsUsedThisMonth: used,
        preferQuality: true,
        modelOverride: { providerId: "llm-pro-prov", modelId: "tier-pro-model" },
      });
      expect(decision.providerId).toBe("llm-fast-prov");
      expect(decision.modelId).toBe("tier-fast-model");
      expect(decision.qualityTier).toBe("fast");
      expect(decision.isFreeTierRun).toBe(true);
      expect(decision.remainingFreeRuns).toBe(4 - used);
    }

    expect(() =>
      router.resolveRoute({
        capability: "llm",
        planTier: "free",
        freeRunsUsedThisMonth: 5,
      }),
    ).toThrowError(expect.objectContaining({ code: "quota_exceeded", retryable: false }));

    expect(() =>
      router.resolveRoute({
        capability: "tts",
        planTier: "free",
        freeRunsUsedThisMonth: 0,
      }),
    ).toThrowError(expect.objectContaining({ code: "tier_not_permitted", retryable: false }));

    expect(() =>
      router.resolveRoute({
        capability: "gen_media",
        planTier: "free",
        freeRunsUsedThisMonth: 0,
      }),
    ).toThrowError(expect.objectContaining({ code: "tier_not_permitted", retryable: false }));
  });

  it("rejects negative, NaN, or non-integer freeRunsUsedThisMonth", () => {
    const router = createModelRouter(BASE_CONFIG);
    for (const bad of [-1, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
      expect(() =>
        router.resolveRoute({
          capability: "llm",
          planTier: "free",
          freeRunsUsedThisMonth: bad,
        }),
      ).toThrowError(expect.objectContaining({ code: "invalid_request", retryable: false }));
    }
  });

  it("routes paid tiers via config and scopes modelOverride strictly by capability + provider", () => {
    const router = createModelRouter(BASE_CONFIG);

    const creator = router.resolveRoute({
      capability: "llm",
      planTier: "creator",
      freeRunsUsedThisMonth: 0,
    });
    expect(creator.modelId).toBe("tier-std-model");

    const proQuality = router.resolveRoute({
      capability: "llm",
      planTier: "pro",
      freeRunsUsedThisMonth: 0,
      preferQuality: true,
    });
    expect(proQuality.modelId).toBe("tier-pro-model");

    const studio = router.resolveRoute({
      capability: "gen_media",
      planTier: "studio",
      freeRunsUsedThisMonth: 0,
    });
    expect(studio.modelId).toBe("gm-hq-model");

    const allowedOverride = router.resolveRoute({
      capability: "llm",
      planTier: "creator",
      freeRunsUsedThisMonth: 0,
      modelOverride: { providerId: "llm-std-prov", modelId: "tier-alt-std" },
    });
    expect(allowedOverride.modelId).toBe("tier-alt-std");

    // Cross-capability override (TTS model into LLM route) rejected.
    expect(() =>
      router.resolveRoute({
        capability: "llm",
        planTier: "pro",
        freeRunsUsedThisMonth: 0,
        modelOverride: { providerId: "tts-prov", modelId: "tts-hq-model" },
      }),
    ).toThrowError(expect.objectContaining({ code: "model_not_allowed" }));

    // Cross-provider override (valid LLM model on wrong providerId) rejected.
    expect(() =>
      router.resolveRoute({
        capability: "llm",
        planTier: "pro",
        freeRunsUsedThisMonth: 0,
        modelOverride: { providerId: "llm-fast-prov", modelId: "tier-pro-model" },
      }),
    ).toThrowError(expect.objectContaining({ code: "model_not_allowed" }));
  });

  it("maps every GenerateIntentKind cleanly to ProviderCapability", () => {
    expect(resolveCapabilityForIntent(GenerateIntentKind.CaptionTranslate)).toBe("llm");
    expect(resolveCapabilityForIntent(GenerateIntentKind.VoiceoverTts)).toBe("tts");
    expect(resolveCapabilityForIntent(GenerateIntentKind.BrollVideo)).toBe("gen_media");
    expect(resolveCapabilityForIntent(GenerateIntentKind.ImageAsset)).toBe("gen_media");
    expect(resolveCapabilityForIntent(GenerateIntentKind.MusicBed)).toBe("gen_media");
    expect(resolveCapabilityForIntent(GenerateIntentKind.SfxClip)).toBe("gen_media");
  });

  it("contains zero hardcoded vendor model IDs inside packages/ai/src/providers/", () => {
    const dir = join(import.meta.dirname, "../../src/providers");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    const banned = /\b(claude-|gpt-|deepseek-|eleven_|kling-|veo-|runway-|gemini-)/i;
    for (const file of files) {
      const content = readFileSync(join(dir, file), "utf8");
      expect(banned.test(content), `Found hardcoded vendor model prefix in ${file}`).toBe(false);
    }
  });
});
