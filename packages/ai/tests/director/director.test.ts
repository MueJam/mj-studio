import { ExecuteMode, FLICKS_PER_SECOND, validateComponentDefinition } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  buildSceneImageIntent,
  buildVoiceoverIntent,
  CreativePlanRequestSchema,
  compileCreativePlanToDeltaBundle,
  computeRequestFingerprint,
  isSafeHttpsAssetUrl,
  MAX_CREATIVE_SCENES,
  normalizeCreativePlan,
  resolvePlanAssets,
} from "../../src/director/index";

describe("packages/ai/src/director", () => {
  it("normalizes CreativePlan with exact int53 Flicks and enforces scene cap", () => {
    const plan = normalizeCreativePlan({
      planId: "plan-1",
      title: "Launch Teaser",
      summary: "Short vertical teaser",
      aspectRatio: "9:16",
      scenes: [
        {
          sceneId: "s1",
          title: "Hook",
          narration: "Welcome to Muejam Studio.",
          visualPrompt: "Minimalist glowing studio desk",
          durationSec: 4,
          assetSlots: [{ slotId: "slot-1", kind: "video", query: "studio desk" }],
        },
        {
          sceneId: "s2",
          title: "Call to Action",
          narration: "Try it free today.",
          visualPrompt: "Bold kinetic logo reveal",
          durationSec: 2.5,
        },
      ],
    });

    expect(plan.widthPx).toBe(1080);
    expect(plan.heightPx).toBe(1920);
    expect(plan.scenes[0]?.durationFlicks).toBe(4 * FLICKS_PER_SECOND);
    expect(plan.scenes[1]?.durationFlicks).toBe(2.5 * FLICKS_PER_SECOND);
    expect(plan.totalDurationFlicks).toBe(6.5 * FLICKS_PER_SECOND);

    const tooMany = Array.from({ length: MAX_CREATIVE_SCENES + 1 }, (_, i) => ({
      sceneId: `s-${i}`,
      title: `Scene ${i}`,
      visualPrompt: "Prompt",
      durationSec: 1,
    }));
    expect(() =>
      normalizeCreativePlan({
        planId: "plan-overflow",
        title: "Overflow",
        summary: "Too many scenes",
        aspectRatio: "16:9",
        scenes: tooMany,
      }),
    ).toThrow(/1\.\.32/);
  });

  it("computes deterministic SHA-256 request fingerprints", () => {
    const base = CreativePlanRequestSchema.parse({
      prompt: "Explain quantum computing in 30s",
      aspectRatio: "16:9",
      maxScenes: 4,
    });
    const same = CreativePlanRequestSchema.parse({
      prompt: "  Explain quantum computing in 30s  ",
      aspectRatio: "16:9",
      maxScenes: 4,
    });
    const different = CreativePlanRequestSchema.parse({
      prompt: "Explain black holes in 30s",
      aspectRatio: "16:9",
      maxScenes: 4,
    });
    expect(computeRequestFingerprint(base)).toMatch(/^[0-9a-f]{64}$/);
    expect(computeRequestFingerprint(base)).toBe(computeRequestFingerprint(same));
    expect(computeRequestFingerprint(base)).not.toBe(computeRequestFingerprint(different));
  });

  it("resolves asset slots and reports owned/stock/generate stats", async () => {
    const plan = normalizeCreativePlan({
      planId: "plan-assets",
      title: "Asset Plan",
      summary: "Slots test",
      aspectRatio: "16:9",
      scenes: [
        {
          sceneId: "s1",
          title: "Intro",
          visualPrompt: "City skyline",
          durationSec: 5,
          assetSlots: [
            { slotId: "a", kind: "video", query: "city" },
            { slotId: "b", kind: "image", query: "logo" },
            { slotId: "c", kind: "music", query: "ambient" },
          ],
        },
      ],
    });
    const result = await resolvePlanAssets("owner-1", plan, {
      async resolveSlot(_ownerId, slot) {
        if (slot.slotId === "a") {
          return { slotId: "a", source: "owned", resolvedAssetId: "asset-owned-1" };
        }
        if (slot.slotId === "b") {
          return {
            slotId: "b",
            source: "stock",
            resolvedUrl: "https://cdn.pixabay.com/photo/logo.png",
          };
        }
        return { slotId: "c", source: "generate" };
      },
    });
    expect(result.stats).toEqual({ total: 3, owned: 1, stock: 1, generate: 1 });
    expect(result.plan.scenes[0]?.assetSlots[0]?.resolvedAssetId).toBe("asset-owned-1");
  });

  it("builds validated scene image and voiceover intents", () => {
    const imgIntent = buildSceneImageIntent({
      sceneId: "s1",
      prompt: "Warm sunset over Cairo",
      aspectRatio: "16:9",
      durationSec: 5,
      startSec: 0,
      targetTrackId: "track:main",
    });
    expect(imgIntent.kind).toBe("image_asset");
    expect(imgIntent.durationFlicks).toBe(5 * FLICKS_PER_SECOND);

    const voIntent = buildVoiceoverIntent({
      sceneId: "s1",
      voiceId: "cairo_male_01",
      text: "Welcome to Cairo.",
      durationSec: 4,
      startSec: 1,
      targetTrackId: "track:audio:vo",
    });
    expect(voIntent.kind).toBe("voiceover_tts");
    expect(voIntent.startFlicks).toBe(1 * FLICKS_PER_SECOND);
    expect(voIntent.metadata).toEqual({ voiceId: "cairo_male_01", sceneId: "s1" });
  });

  it("compiles a CreativePlan deterministically into a pure DeltaBundle and valid Components", () => {
    const plan = normalizeCreativePlan({
      planId: "plan-compile",
      title: "Product Walkthrough",
      summary: "Two-scene compile check",
      aspectRatio: "16:9",
      scenes: [
        {
          sceneId: "s1",
          title: "Open",
          narration: "Hello world",
          visualPrompt: "Bright workspace",
          durationSec: 5,
          voiceId: "voice-1",
          overlayText: "Hello",
          assetSlots: [
            { slotId: "v1", kind: "video", query: "workspace", resolvedAssetId: "owned-v1" },
          ],
        },
        {
          sceneId: "s2",
          title: "Close",
          narration: "Start editing",
          visualPrompt: "Glowing timeline",
          durationSec: 3,
        },
      ],
    });

    const compiled = compileCreativePlanToDeltaBundle(plan, {
      bundleId: "bundle-test",
      baseRev: 2,
      mode: ExecuteMode.DryRun,
    });
    expect(compiled.sceneCount).toBe(2);
    expect(compiled.totalDurationFlicks).toBe(8 * FLICKS_PER_SECOND);
    expect(compiled.bundle.baseRev).toBe(2);
    expect(compiled.bundle.mode).toBe(ExecuteMode.DryRun);
    expect(compiled.bundle.generateIntents.length).toBeGreaterThanOrEqual(2);
    expect(compiled.components).toHaveLength(2);
    for (const comp of compiled.components) {
      expect(validateComponentDefinition(comp).ok).toBe(true);
    }
  });

  it("blocks SSRF and non-HTTPS URLs in asset slot resolution (M3)", () => {
    expect(isSafeHttpsAssetUrl("https://cdn.pixabay.com/photo/logo.png")).toBe(true);
    for (const bad of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "http://cdn.pixabay.com/a.png",
      "http://127.0.0.1/secret",
      "https://127.0.0.1/secret",
      "https://localhost/admin",
      "http://169.254.169.254/latest/meta-data/",
      "https://169.254.169.254/latest/meta-data/",
      "https://10.0.0.5/internal",
      "https://192.168.1.1/router",
      "https://[::1]/local",
      "https://user:pass@cdn.example.com/a.png",
    ]) {
      expect(isSafeHttpsAssetUrl(bad)).toBe(false);
    }
    expect(() =>
      normalizeCreativePlan({
        planId: "plan-ssrf",
        title: "SSRF",
        summary: "Blocked URL",
        aspectRatio: "16:9",
        scenes: [
          {
            sceneId: "s1",
            title: "Bad",
            visualPrompt: "test",
            durationSec: 2,
            assetSlots: [
              {
                slotId: "bad-slot",
                kind: "image",
                query: "x",
                resolvedUrl: "http://169.254.169.254/latest/meta-data/",
              },
            ],
          },
        ],
      }),
    ).toThrow();
  });
});
