"use client";

import { useEffect, useRef, useState } from "react";
import type { BrandKitRecord } from "./brand-kits-api";
import {
  CAPTION_PRESET_OPTIONS,
  DEFAULT_PALETTE_PRESETS,
  FONT_FAMILY_OPTIONS,
} from "./palette-presets";

const FALLBACK_PRESET = DEFAULT_PALETTE_PRESETS[0] as (typeof DEFAULT_PALETTE_PRESETS)[number];

function strField(obj: Readonly<Record<string, unknown>>, key: string, fallback: string): string {
  const val = obj[key];
  return typeof val === "string" && val.trim().length > 0 ? val : fallback;
}

export function useBrandKitDraft(kit: BrandKitRecord) {
  const defaultFont = FONT_FAMILY_OPTIONS[0] ?? "Cairo";
  const defaultCap = CAPTION_PRESET_OPTIONS[0] ?? "clean-bottom";
  const [name, setName] = useState(kit.name);
  const [font, setFont] = useState(strField(kit.fontsJson, "primary", defaultFont));
  const [primary, setPrimary] = useState(
    strField(kit.paletteJson, "primary", FALLBACK_PRESET.primary),
  );
  const [accent, setAccent] = useState(strField(kit.paletteJson, "accent", FALLBACK_PRESET.accent));
  const [bg, setBg] = useState(strField(kit.paletteJson, "background", FALLBACK_PRESET.background));
  const [caption, setCaption] = useState(strField(kit.captionPresetJson, "style", defaultCap));

  const kitRef = useRef(kit);
  kitRef.current = kit;
  const kitId = kit.id;

  useEffect(() => {
    const k = kitRef.current;
    setName(k.name);
    setFont(strField(k.fontsJson, "primary", defaultFont));
    setPrimary(strField(k.paletteJson, "primary", FALLBACK_PRESET.primary));
    setAccent(strField(k.paletteJson, "accent", FALLBACK_PRESET.accent));
    setBg(strField(k.paletteJson, "background", FALLBACK_PRESET.background));
    setCaption(strField(k.captionPresetJson, "style", defaultCap));
  }, [defaultCap, defaultFont, kitId]);

  return {
    name,
    setName,
    font,
    setFont,
    primary,
    setPrimary,
    accent,
    setAccent,
    bg,
    setBg,
    caption,
    setCaption,
  };
}
