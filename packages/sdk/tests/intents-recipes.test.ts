import { describe, expect, test } from "vitest";
import {
  credits,
  durationFlicks,
  FLICKS_PER_SECOND,
  generateIntentId,
  nonNegativeFlicks,
  trackId,
} from "../src/flicks";
import {
  computeEstimatedCredits,
  DEFAULT_CREDIT_RATES,
  estimateDefaultIntentCredits,
  MAX_INTENT_PROMPT_CHARS,
  MAX_METADATA_SCAN_DEPTH,
  validateGenerateIntent,
} from "../src/intents";
import {
  ALLOWED_FONT_IDS,
  MAX_RECIPE_PAYLOAD_BYTES,
  MAX_SILENCE_PADDING_MS,
  MIN_SILENCE_PADDING_MS,
  utf8ByteLength,
  validateBrandKit,
  validateEditingRecipe,
} from "../src/recipes";
import {
  AspectRatioPreset,
  type BrandKit,
  type EditingRecipe,
  FitMode,
  type GenerateIntent,
  GenerateIntentKind,
  SCHEMA_VERSION,
} from "../src/timeline";

function makeValidIntent(overrides: Partial<GenerateIntent> = {}): GenerateIntent {
  return {
    intentId: generateIntentId("intent-001"),
    kind: GenerateIntentKind.BrollVideo,
    targetTrackId: trackId("track-overlay-1"),
    startFlicks: nonNegativeFlicks(0),
    durationFlicks: durationFlicks(FLICKS_PER_SECOND * 5),
    prompt: "Soft sunlit studio desk with a laptop and notebook",
    estimatedCreditsMax: credits(DEFAULT_CREDIT_RATES.genVideoPer5s),
    ...overrides,
  };
}

function makeValidRecipe(overrides: Partial<EditingRecipe> = {}): EditingRecipe {
  return {
    schemaVersion: SCHEMA_VERSION,
    slug: "clean-podcast-cut",
    name: "Clean Podcast Cut",
    description: "Balanced voice ducking with tight silence trimming.",
    isPublic: true,
    targetAspect: AspectRatioPreset.Vertical9x16,
    defaultFitMode: FitMode.Cover,
    captionStyle: {
      fontFamily: "Inter",
      fontSizePx: 42,
      colorHex: "#FFFFFF",
      strokeColorHex: "#111827CC",
      strokeWidthPx: 2,
      positionYNorm: 0.78,
      maxCharsPerLine: 24,
      animationPreset: "karaoke",
    },
    ducking: {
      enabled: true,
      thresholdDb: -24,
      ratio: 4,
      kneeWidthDb: 6,
      attackMs: 12,
      releaseMs: 180,
      lookaheadMs: 8,
    },
    silence: {
      enabled: true,
      thresholdDb: -42,
      minSilenceDurationMs: 450,
      paddingMs: 80,
    },
    ...overrides,
  };
}

function makeValidBrandKit(overrides: Partial<BrandKit> = {}): BrandKit {
  return {
    id: "bk-001",
    ownerId: "user-001",
    name: "Muejam Default",
    palette: {
      primaryHex: "#0F172A",
      secondaryHex: "#334155",
      accentHex: "#F97316",
      backgroundHex: "#FFFFFF",
      textHex: "#020617",
    },
    fonts: {
      headingFamily: "Space Grotesk",
      bodyFamily: "Inter",
      captionFamily: "Plus Jakarta Sans",
    },
    captionPreset: makeValidRecipe().captionStyle,
    ...overrides,
  };
}

function nestObject(depth: number, leaf: Record<string, unknown>): Record<string, unknown> {
  let current = leaf;
  for (let i = 0; i < depth; i += 1) {
    current = { [`level${depth - i}`]: current };
  }
  return current;
}

describe("intents validation & credit estimation", () => {
  test("accepts valid intent and aligns with GTM §4.2 credit rates", () => {
    expect(DEFAULT_CREDIT_RATES).toEqual({
      localAction: 0,
      aiEditPass: 2,
      ttsPerMinute: 10,
      genVideoPer5s: 40,
    });
    expect(validateGenerateIntent(makeValidIntent())).toEqual({ ok: true });
    expect(
      estimateDefaultIntentCredits(
        GenerateIntentKind.BrollVideo,
        durationFlicks(FLICKS_PER_SECOND * 6),
      ),
    ).toBe(credits(80));
    expect(
      estimateDefaultIntentCredits(
        GenerateIntentKind.VoiceoverTts,
        durationFlicks(FLICKS_PER_SECOND * 61),
      ),
    ).toBe(credits(20));
    expect(
      estimateDefaultIntentCredits(
        GenerateIntentKind.CaptionTranslate,
        durationFlicks(FLICKS_PER_SECOND * 10),
      ),
    ).toBe(credits(2));
  });

  test("rejects prompts exceeding max length or containing secret tokens", () => {
    const tooLong = validateGenerateIntent(
      makeValidIntent({ prompt: "a".repeat(MAX_INTENT_PROMPT_CHARS + 1) }),
    );
    expect(tooLong.ok).toBe(false);

    const leakedTokens = [
      "use sk-proj-1234567890",
      "token ghp_abcdef123456",
      "jwt eyJhbGciOiJIUzI1NiJ9",
      `aws ${"AKIA"}${"IOSFODNN7EXAMPLE"}`,
      "header bearer abcdef123456",
      "Authorization: Bearer tok.en_12345",
    ];
    for (const prompt of leakedTokens) {
      expect(validateGenerateIntent(makeValidIntent({ prompt })).ok).toBe(false);
    }

    // Benign hyphenated words must not trigger false positives.
    expect(validateGenerateIntent(makeValidIntent({ prompt: "task-list on a desk-lamp" }))).toEqual(
      { ok: true },
    );
  });

  test("rejects secret keys nested at depth <= 8, depth > 8, and circular metadata", () => {
    const nestedSecret = nestObject(MAX_METADATA_SCAN_DEPTH, { apiKey: "redacted" });
    const secretRes = validateGenerateIntent(makeValidIntent({ metadata: nestedSecret }));
    expect(secretRes.ok).toBe(false);
    if (!secretRes.ok) {
      expect(secretRes.errors.some((err) => err.includes("secret key"))).toBe(true);
    }

    const tooDeep = nestObject(MAX_METADATA_SCAN_DEPTH + 1, { safe: true });
    const deepRes = validateGenerateIntent(makeValidIntent({ metadata: tooDeep }));
    expect(deepRes.ok).toBe(false);
    if (!deepRes.ok) {
      expect(deepRes.errors.some((err) => err.includes("maximum scan depth"))).toBe(true);
    }

    const cyclic: Record<string, unknown> = { label: "ok" };
    cyclic.self = cyclic;
    const cyclicRes = validateGenerateIntent(makeValidIntent({ metadata: cyclic }));
    expect(cyclicRes.ok).toBe(false);
    if (!cyclicRes.ok) {
      expect(cyclicRes.errors.some((err) => err.includes("circular reference"))).toBe(true);
    }
  });

  test("computes overflow-checked credit sums", () => {
    const sum = computeEstimatedCredits([
      makeValidIntent({ estimatedCreditsMax: credits(40) }),
      makeValidIntent({ estimatedCreditsMax: credits(10) }),
    ]);
    expect(sum).toBe(credits(50));
    expect(() =>
      computeEstimatedCredits([
        { estimatedCreditsMax: credits(Number.MAX_SAFE_INTEGER) },
        { estimatedCreditsMax: credits(1) },
      ]),
    ).toThrow(RangeError);
  });
});

describe("recipes & brand kit validation", () => {
  test("utf8ByteLength matches exact UTF-8 byte counts without TextEncoder", () => {
    expect(utf8ByteLength("")).toBe(0);
    expect(utf8ByteLength("ascii")).toBe(5);
    expect(utf8ByteLength("é")).toBe(2);
    expect(utf8ByteLength("م")).toBe(2);
    expect(utf8ByteLength("中")).toBe(3);
    expect(utf8ByteLength("مرحبا")).toBe(10);
    expect(utf8ByteLength("🎬")).toBe(4);
    expect(utf8ByteLength("aé中🎬")).toBe(10);
  });

  test("validates EditingRecipe strictly without mutating inputs", () => {
    expect(ALLOWED_FONT_IDS.includes("Cairo")).toBe(true);
    expect(validateEditingRecipe(makeValidRecipe())).toEqual({ ok: true });

    const lowPad = makeValidRecipe({
      silence: { ...makeValidRecipe().silence, paddingMs: MIN_SILENCE_PADDING_MS - 1 },
    });
    expect(validateEditingRecipe(lowPad).ok).toBe(false);
    expect(lowPad.silence.paddingMs).toBe(MIN_SILENCE_PADDING_MS - 1);

    const highPad = makeValidRecipe({
      silence: { ...makeValidRecipe().silence, paddingMs: MAX_SILENCE_PADDING_MS + 1 },
    });
    expect(validateEditingRecipe(highPad).ok).toBe(false);

    expect(validateEditingRecipe(makeValidRecipe({ slug: "Bad_Slug" })).ok).toBe(false);
    expect(
      validateEditingRecipe(
        makeValidRecipe({
          captionStyle: { ...makeValidRecipe().captionStyle, fontFamily: "Comic Sans MS" },
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateEditingRecipe(
        makeValidRecipe({
          captionStyle: { ...makeValidRecipe().captionStyle, colorHex: "#GGG" },
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateEditingRecipe(
        makeValidRecipe({ ducking: { ...makeValidRecipe().ducking, ratio: 0.5 } }),
      ).ok,
    ).toBe(false);
    expect(
      validateEditingRecipe(makeValidRecipe({ description: "x".repeat(MAX_RECIPE_PAYLOAD_BYTES) }))
        .ok,
    ).toBe(false);
  });

  test("validates BrandKit logo MIME strictly (accepts PNG/WebP, rejects SVG)", () => {
    const pngKit = makeValidBrandKit({
      logoAsset: {
        logoR2Key: "brands/u1/logo.png",
        logoMimeType: "image/png",
        widthPx: 256,
        heightPx: 256,
      },
    });
    expect(validateBrandKit(pngKit)).toEqual({ ok: true });

    const webpKit = makeValidBrandKit({
      logoAsset: {
        logoR2Key: "brands/u1/logo.webp",
        logoMimeType: "image/webp",
        widthPx: 128,
        heightPx: 128,
      },
    });
    expect(validateBrandKit(webpKit)).toEqual({ ok: true });

    const svgKit = makeValidBrandKit({
      logoAsset: {
        logoR2Key: "brands/u1/logo.svg",
        logoMimeType: "image/svg+xml" as "image/png",
        widthPx: 128,
        heightPx: 128,
      },
    });
    expect(validateBrandKit(svgKit).ok).toBe(false);
  });
});
