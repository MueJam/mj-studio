import { type BrandKit, type EditingRecipe, validateEditingRecipe } from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import { buildBrandKitCaptionUpdates } from "../../../src/studio-runtime/extensions/brand-kits/brand-kit-apply";
import {
  createBrandKitClient,
  validateLogoFilePreUpload,
} from "../../../src/studio-runtime/extensions/brand-kits/brand-kit-client";
import { applyRecipeToProject } from "../../../src/studio-runtime/extensions/recipes/recipe-apply";
import {
  createRecipeClient,
  readLocalRecipes,
  STARTER_RECIPES,
  writeLocalRecipes,
} from "../../../src/studio-runtime/extensions/recipes/recipe-client";
import type { TimelineViewModel } from "../../../src/studio-runtime/timeline/types";

function makeCaptionModel(): TimelineViewModel {
  return {
    durationFlicks: 2 * 705_600_000,
    fpsNum: 30,
    fpsDen: 1,
    tracks: [
      {
        trackId: "trk-cap",
        kind: "caption",
        label: "Captions",
        items: [
          {
            id: "c1",
            kind: "clip",
            label: "Line 1",
            mediaKind: "caption",
            captionText: "Hello",
            captionFontFamily: "Inter",
            captionFontSizePx: 32,
            startFlicks: 0,
            durationFlicks: 705_600_000,
          },
        ],
      },
    ],
  };
}

function makeKit(): BrandKit {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    ownerId: "22222222-2222-4222-8222-222222222222",
    name: "Cairo Studio",
    palette: {
      primaryHex: "#4300DB",
      secondaryHex: "#171411",
      accentHex: "#FF5A1F",
      backgroundHex: "#F6F0E6",
      textHex: "#171411",
    },
    fonts: {
      headingFamily: "Cairo",
      bodyFamily: "Inter",
      captionFamily: "Space Grotesk",
    },
    captionPreset: {
      fontFamily: "Space Grotesk",
      fontSizePx: 54,
      colorHex: "#FFFFFF",
      strokeColorHex: "#111111",
      strokeWidthPx: 3,
      positionYNorm: 0.8,
      maxCharsPerLine: 24,
      animationPreset: "pop",
    },
  };
}

describe("T-031 recipes & brand kits validation, API clients, and 1-click apply", () => {
  it("validates all starter recipes strictly with @muejam/sdk", () => {
    expect(STARTER_RECIPES.length).toBeGreaterThanOrEqual(3);
    for (const r of STARTER_RECIPES) {
      expect(validateEditingRecipe(r).ok, r.slug).toBe(true);
    }
  });

  it("applies a recipe to ducking, silence params, and caption clips atomically", () => {
    const recipe = STARTER_RECIPES[0] as EditingRecipe;
    const result = applyRecipeToProject(makeCaptionModel(), recipe);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.duckingPatch.thresholdDb).toBe(recipe.ducking.thresholdDb);
    expect(result.silenceParams.paddingMs).toBeGreaterThanOrEqual(30);
    expect(result.silenceParams.paddingMs).toBeLessThanOrEqual(150);
    expect(result.updates[0]?.items[0]?.captionFontFamily).toBe(recipe.captionStyle.fontFamily);
    expect(result.updates[0]?.items[0]?.captionFontSizePx).toBe(recipe.captionStyle.fontSizePx);
  });

  it("fails closed on corrupted localStorage recipes and passes credentials: include on fetch", async () => {
    const map = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
    storage.setItem("muejam.recipes.v1", JSON.stringify([{ slug: "BAD!", broken: true }]));
    expect(readLocalRecipes(storage)).toEqual([]);
    writeLocalRecipes(STARTER_RECIPES.slice(0, 1), storage);
    expect(readLocalRecipes(storage)).toHaveLength(1);

    const fetchFn = vi.fn(async () =>
      Response.json({
        recipe: {
          slug: "podcast-clean",
          name: "Podcast Clean",
          description: "Clean cuts",
          presetJson: STARTER_RECIPES[0],
          updatedAt: "2026-12-24T00:00:00Z",
        },
      }),
    );
    const client = createRecipeClient({ fetchImpl: fetchFn, storage });
    const loaded = await client.getPublicBySlug("podcast-clean");
    expect(loaded?.slug).toBe("podcast-clean");
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/recipes/podcast-clean",
      expect.objectContaining({ credentials: "include" }),
    );
    await expect(client.getPublicBySlug("INVALID SLUG")).resolves.toBeNull();
  });

  it("rejects SVG, fake PNG, and >256 KiB logos before upload and sends raw bytes with credentials: include", async () => {
    const svg = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e]);
    expect(validateLogoFilePreUpload(svg, "image/svg+xml").ok).toBe(false);
    expect(validateLogoFilePreUpload(new Uint8Array([1, 2, 3, 4]), "image/png").ok).toBe(false);
    const big = new Uint8Array(256 * 1024 + 1);
    expect(validateLogoFilePreUpload(big, "image/png").ok).toBe(false);

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(validateLogoFilePreUpload(png, "image/png").ok).toBe(true);
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(validateLogoFilePreUpload(webp, "image/webp").ok).toBe(true);

    const fetchFn = vi.fn(async () => Response.json({ logoUrl: "/api/brand-kits/id/logo" }));
    const client = createBrandKitClient({ fetchImpl: fetchFn });
    const uploaded = await client.uploadLogo(
      "11111111-1111-4111-8111-111111111111",
      png,
      "image/png",
    );
    expect(uploaded.ok).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(
      "/api/brand-kits/11111111-1111-4111-8111-111111111111/logo",
      expect.objectContaining({
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "image/png" },
      }),
    );
  });

  it("builds a single replaceTracksBatch caption update for Brand Kit apply", () => {
    const updates = buildBrandKitCaptionUpdates(makeCaptionModel(), makeKit());
    expect(updates).toHaveLength(1);
    expect(updates[0]?.items[0]?.captionFontFamily).toBe("Space Grotesk");
    expect(updates[0]?.items[0]?.captionFontSizePx).toBe(54);
  });

  it("unwraps edge-api BrandKitRecord DTOs (fontsJson/paletteJson/captionPresetJson) and surfaces 400/500 errors", async () => {
    const kit = makeKit();
    const record = {
      id: kit.id,
      ownerId: kit.ownerId,
      name: kit.name,
      fontsJson: kit.fonts,
      paletteJson: kit.palette,
      captionPresetJson: kit.captionPreset,
    };
    const listFetch = vi.fn(async () => Response.json({ brandKits: [record] }));
    const client = createBrandKitClient({ fetchImpl: listFetch });
    const loaded = await client.list();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.palette.primaryHex).toBe("#4300DB");

    const errFetch = vi.fn(async () => new Response("bad", { status: 400 }));
    const errKitClient = createBrandKitClient({ fetchImpl: errFetch });
    expect((await errKitClient.create(kit)).ok).toBe(false);
    expect(await errKitClient.remove(kit.id)).toBe(false);

    const errRecipeClient = createRecipeClient({ fetchImpl: errFetch });
    expect((await errRecipeClient.save(STARTER_RECIPES[0] as EditingRecipe)).ok).toBe(false);
  });
});
