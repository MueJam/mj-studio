import { describe, expect, it } from "vitest";
import {
  ALLOWED_FONT_IDS,
  applyCaptionTemplate,
  buildToolHref,
  CAPTION_TEMPLATE_IDS,
  CAPTION_TEMPLATES,
  clampTransitionDurationFlicks,
  durationFlicks,
  FLICKS_PER_SECOND,
  findMotionPackItem,
  getCaptionTemplateById,
  getMotionPackById,
  getThumbnailPresetById,
  getThumbnailTypographyPairingById,
  getToolById,
  getTransitionById,
  HEX_COLOR_REGEX,
  listMotionPackItems,
  listToolsByCategory,
  MOTION_ITEM_CATEGORIES,
  MOTION_PACK_IDS,
  MOTION_PACKS,
  secondsToFlicks,
  THUMBNAIL_PRESET_IDS,
  THUMBNAIL_PRESETS,
  THUMBNAIL_TYPOGRAPHY_PAIRINGS,
  TOOL_IDS,
  TOOLS_REGISTRY,
  TRANSITION_IDS,
  TRANSITION_REGISTRY,
} from "../src/index";

function assertDeepFrozenAndJsonSafe(value: unknown): void {
  const serialized = JSON.stringify(value);
  expect(typeof serialized).toBe("string");
  expect(JSON.parse(serialized)).toEqual(value);

  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === null || typeof cur !== "object") continue;
    expect(Object.isFrozen(cur)).toBe(true);
    for (const child of Object.values(cur as Record<string, unknown>)) {
      stack.push(child);
    }
  }
}

describe("@muejam/sdk Studio Motion Packs", () => {
  it("exposes all 6 deeply frozen motion packs with curated categories and lookups", () => {
    expect(MOTION_PACK_IDS).toEqual([
      "business",
      "education",
      "finance",
      "gaming",
      "marketing",
      "podcast",
    ]);
    expect(MOTION_PACKS).toHaveLength(6);
    assertDeepFrozenAndJsonSafe(MOTION_PACKS);

    for (const pack of MOTION_PACKS) {
      expect(getMotionPackById(pack.id)).toBe(pack);
      expect(pack.nameAr.length).toBeGreaterThan(0);
      expect(HEX_COLOR_REGEX.test(pack.accentColorHex)).toBe(true);
      const categories = new Set(pack.items.map((item) => item.category));
      for (const cat of MOTION_ITEM_CATEGORIES) {
        expect(categories.has(cat)).toBe(true);
      }
      for (const item of pack.items) {
        expect(findMotionPackItem(item.id)).toBe(item);
        expect(item.defaultDurationFlicks).toBeGreaterThan(0);
        expect(item.componentId.startsWith(`pack.${pack.id}.`)).toBe(true);
      }
    }

    expect(getMotionPackById("nonexistent")).toBeUndefined();
    expect(getMotionPackById("__proto__")).toBeUndefined();
    expect(findMotionPackItem("missing-item")).toBeUndefined();
    expect(listMotionPackItems("finance")).toHaveLength(5);
    expect(listMotionPackItems("finance", "callout")).toHaveLength(1);
    expect(listMotionPackItems(undefined, "badge")).toHaveLength(6);
  });
});

describe("@muejam/sdk Caption Templates", () => {
  it("exposes all 6 templates with allowlisted fonts and pure RTL/LTR applyCaptionTemplate()", () => {
    expect(CAPTION_TEMPLATE_IDS).toEqual([
      "bold-pop",
      "cairo-editorial",
      "minimal-bar",
      "kinetic-highlight",
      "karaoke-glow",
      "news-lower-third",
    ]);
    expect(CAPTION_TEMPLATES).toHaveLength(6);
    assertDeepFrozenAndJsonSafe(CAPTION_TEMPLATES);

    const allowedFonts = new Set(ALLOWED_FONT_IDS);
    for (const tpl of CAPTION_TEMPLATES) {
      expect(getCaptionTemplateById(tpl.id)).toBe(tpl);
      expect(allowedFonts.has(tpl.arabicFontFamily)).toBe(true);
      expect(allowedFonts.has(tpl.latinFontFamily)).toBe(true);
      expect(allowedFonts.has(tpl.style.fontFamily)).toBe(true);
    }

    const arApplied = applyCaptionTemplate("bold-pop", {
      locale: "ar",
      fontSizeScale: 1.25,
      positionYNorm: 0.99,
      highlightColorHex: "#38BDF8",
    });
    assertDeepFrozenAndJsonSafe(arApplied);
    expect(arApplied.direction).toBe("rtl");
    expect(arApplied.style.fontFamily).toBe("Cairo");
    expect(arApplied.style.fontSizePx).toBe(Math.round(58 * 1.25));
    expect(arApplied.style.positionYNorm).toBeCloseTo(1 - 0.14, 6);
    expect(arApplied.style.highlightColorHex).toBe("#38BDF8");

    const enApplied = applyCaptionTemplate("cairo-editorial", {
      locale: "en",
      positionYNorm: 0.01,
    });
    expect(enApplied.direction).toBe("ltr");
    expect(enApplied.style.fontFamily).toBe("Plus Jakarta Sans");
    expect(enApplied.style.positionYNorm).toBeCloseTo(0.1, 6);

    expect(getCaptionTemplateById("unknown")).toBeUndefined();
    expect(() => applyCaptionTemplate("unknown" as never)).toThrow(RangeError);
  });
});

describe("@muejam/sdk Transitions Registry", () => {
  it("exposes all 6 transitions with exact Flicks durations and clamps within clip bounds", () => {
    expect(TRANSITION_IDS).toEqual([
      "cross-dissolve",
      "slide-left",
      "slide-right",
      "zoom-in",
      "wipe-left",
      "glitch-cut",
    ]);
    expect(TRANSITION_REGISTRY).toHaveLength(6);
    assertDeepFrozenAndJsonSafe(TRANSITION_REGISTRY);

    const dissolve = getTransitionById("cross-dissolve");
    expect(dissolve).toBeDefined();
    expect(dissolve?.kernelCode).toBe(0);
    expect(dissolve?.defaultDurationFlicks).toBe(secondsToFlicks(0.5));
    expect(dissolve?.defaultDurationFlicks).toBe(FLICKS_PER_SECOND / 2);

    // Clamps below min, above max, and to clip duration.
    expect(clampTransitionDurationFlicks("cross-dissolve", 10)).toBe(secondsToFlicks(0.1));
    expect(clampTransitionDurationFlicks("cross-dissolve", secondsToFlicks(9))).toBe(
      secondsToFlicks(3.0),
    );
    const shortClip = durationFlicks(secondsToFlicks(0.2));
    expect(clampTransitionDurationFlicks("cross-dissolve", secondsToFlicks(1), shortClip)).toBe(
      shortClip,
    );
    expect(clampTransitionDurationFlicks("glitch-cut", Number.NaN)).toBe(secondsToFlicks(0.25));
    expect(getTransitionById("missing")).toBeUndefined();
  });
});

describe("@muejam/sdk Thumbnail Presets & Typography", () => {
  it("exposes YouTube 1280x720, Shorts 1080x1920, Square 1080x1080 and Arabic/Latin pairings", () => {
    expect(THUMBNAIL_PRESET_IDS).toEqual(["youtube-landscape", "shorts-vertical", "square-social"]);
    expect(THUMBNAIL_PRESETS).toHaveLength(3);
    assertDeepFrozenAndJsonSafe(THUMBNAIL_PRESETS);
    assertDeepFrozenAndJsonSafe(THUMBNAIL_TYPOGRAPHY_PAIRINGS);

    const yt = getThumbnailPresetById("youtube-landscape");
    const shorts = getThumbnailPresetById("shorts-vertical");
    const sq = getThumbnailPresetById("square-social");
    expect([yt?.widthPx, yt?.heightPx]).toEqual([1280, 720]);
    expect([shorts?.widthPx, shorts?.heightPx]).toEqual([1080, 1920]);
    expect([sq?.widthPx, sq?.heightPx]).toEqual([1080, 1080]);

    const allowedFonts = new Set(ALLOWED_FONT_IDS);
    for (const preset of THUMBNAIL_PRESETS) {
      const pairing = getThumbnailTypographyPairingById(preset.defaultTypographyId);
      expect(pairing).toBeDefined();
      expect(allowedFonts.has(pairing?.arabicHeadingFont ?? "")).toBe(true);
      expect(allowedFonts.has(pairing?.latinHeadingFont ?? "")).toBe(true);
      expect(preset.safeZone.insetLeftPx).toBeGreaterThan(0);
    }
  });
});

describe("@muejam/sdk Tools Registry", () => {
  it("exposes exact 11 Studio tools with Arabic/English copy, lookup, and QuickJS-safe href builder", () => {
    expect(TOOL_IDS).toEqual([
      "video-studio",
      "script-writer",
      "tts-voiceover",
      "stt-transcript",
      "ai-image",
      "thumbnail-studio",
      "motion-scenes",
      "content-audit",
      "auto-captions",
      "stock-sfx",
      "ai-director",
    ]);
    expect(TOOLS_REGISTRY).toHaveLength(11);
    assertDeepFrozenAndJsonSafe(TOOLS_REGISTRY);

    for (const tool of TOOLS_REGISTRY) {
      expect(getToolById(tool.id)).toBe(tool);
      expect(tool.labelEn.length).toBeGreaterThan(0);
      expect(tool.labelAr.length).toBeGreaterThan(0);
      expect(tool.estimatedCredits).toBeGreaterThanOrEqual(0);
    }

    expect(listToolsByCategory("audio").map((t) => t.id)).toEqual([
      "tts-voiceover",
      "stt-transcript",
      "stock-sfx",
    ]);
    expect(buildToolHref("video-studio")).toBe("/studio");
    expect(
      buildToolHref("auto-captions", {
        projectId: "proj-1",
        template: "cairo-editorial",
        rtl: true,
        ignored: undefined,
      }),
    ).toBe("/tools/auto-captions?projectId=proj-1&rtl=true&template=cairo-editorial");
    expect(getToolById("does-not-exist")).toBeUndefined();
    expect(() => buildToolHref("bad-tool" as never)).toThrow(RangeError);
  });
});
