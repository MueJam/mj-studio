import { HEX_COLOR_REGEX } from "./recipes";
import type { RecipeCaptionStyle } from "./timeline";

export const CAPTION_TEMPLATE_IDS = [
  "bold-pop",
  "cairo-editorial",
  "minimal-bar",
  "kinetic-highlight",
  "karaoke-glow",
  "news-lower-third",
] as const;

export type CaptionTemplateId = (typeof CAPTION_TEMPLATE_IDS)[number];

export type CaptionDirection = "rtl" | "ltr" | "auto";
export type CaptionTextAlign = "start" | "center" | "end";

export interface CaptionSafeZone {
  readonly insetLeftNorm: number;
  readonly insetRightNorm: number;
  readonly insetTopNorm: number;
  readonly insetBottomNorm: number;
  readonly anchorYNorm: number;
  readonly textAlign: CaptionTextAlign;
}

export interface CaptionTemplate {
  readonly id: CaptionTemplateId;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly defaultDirection: CaptionDirection;
  readonly arabicFontFamily: string;
  readonly latinFontFamily: string;
  readonly style: RecipeCaptionStyle;
  readonly safeZone: CaptionSafeZone;
}

export interface ApplyCaptionTemplateOptions {
  readonly locale?: "ar" | "en";
  readonly direction?: CaptionDirection;
  readonly fontSizeScale?: number;
  readonly highlightColorHex?: string;
  readonly positionYNorm?: number;
}

export interface AppliedCaptionStyle {
  readonly templateId: CaptionTemplateId;
  readonly direction: "rtl" | "ltr";
  readonly style: RecipeCaptionStyle;
  readonly safeZone: CaptionSafeZone;
}

function freezeTemplate(template: CaptionTemplate): CaptionTemplate {
  return Object.freeze({
    ...template,
    style: Object.freeze({ ...template.style }),
    safeZone: Object.freeze({ ...template.safeZone }),
  });
}

/** Six Studio caption style templates with RTL Arabic & English safe-zone specs. */
export const CAPTION_TEMPLATES: readonly CaptionTemplate[] = Object.freeze([
  freezeTemplate({
    id: "bold-pop",
    nameEn: "Bold Pop",
    nameAr: "بولد بوب",
    descriptionEn: "High-impact creator captions with punchy pop animation and crisp outline.",
    descriptionAr: "ترجمة جريئة بظهور نابض وحدود واضحة لمقاطع الشورتس والريلز.",
    defaultDirection: "auto",
    arabicFontFamily: "Cairo",
    latinFontFamily: "Montserrat",
    style: {
      fontFamily: "Cairo",
      fontSizePx: 58,
      colorHex: "#FFFFFF",
      strokeColorHex: "#0F172A",
      strokeWidthPx: 6,
      highlightColorHex: "#FACC15",
      positionYNorm: 0.78,
      maxCharsPerLine: 22,
      animationPreset: "pop",
    },
    safeZone: {
      insetLeftNorm: 0.08,
      insetRightNorm: 0.08,
      insetTopNorm: 0.12,
      insetBottomNorm: 0.14,
      anchorYNorm: 0.78,
      textAlign: "center",
    },
  }),
  freezeTemplate({
    id: "cairo-editorial",
    nameEn: "Cairo Editorial",
    nameAr: "تحريري القاهرة",
    descriptionEn: "Refined Arabic-first editorial subtitles tuned for documentaries and essays.",
    descriptionAr: "ترجمة تحريرية متوازنة بخط القاهرة مثالية للوثائقيات والمحتوى المعرفي.",
    defaultDirection: "rtl",
    arabicFontFamily: "Cairo",
    latinFontFamily: "Plus Jakarta Sans",
    style: {
      fontFamily: "Cairo",
      fontSizePx: 46,
      colorHex: "#F8FAFC",
      strokeColorHex: "#020617",
      strokeWidthPx: 2,
      backgroundHex: "#0F172ACC",
      highlightColorHex: "#38BDF8",
      positionYNorm: 0.84,
      maxCharsPerLine: 34,
      animationPreset: "fade",
    },
    safeZone: {
      insetLeftNorm: 0.07,
      insetRightNorm: 0.07,
      insetTopNorm: 0.1,
      insetBottomNorm: 0.1,
      anchorYNorm: 0.84,
      textAlign: "center",
    },
  }),
  freezeTemplate({
    id: "minimal-bar",
    nameEn: "Minimal Bar",
    nameAr: "شريط بسيط",
    descriptionEn: "Clean translucent pill bar that stays unobtrusive over busy footage.",
    descriptionAr: "شريط شفاف أنيق يحافظ على وضوح النص دون تشويش على المشهد.",
    defaultDirection: "auto",
    arabicFontFamily: "Noto Sans Arabic",
    latinFontFamily: "Inter",
    style: {
      fontFamily: "Inter",
      fontSizePx: 42,
      colorHex: "#FFFFFF",
      strokeColorHex: "#000000",
      strokeWidthPx: 0,
      backgroundHex: "#09090BBF",
      positionYNorm: 0.86,
      maxCharsPerLine: 38,
      animationPreset: "none",
    },
    safeZone: {
      insetLeftNorm: 0.06,
      insetRightNorm: 0.06,
      insetTopNorm: 0.08,
      insetBottomNorm: 0.08,
      anchorYNorm: 0.86,
      textAlign: "center",
    },
  }),
  freezeTemplate({
    id: "kinetic-highlight",
    nameEn: "Kinetic Highlight",
    nameAr: "تظليل حركي",
    descriptionEn: "Active-word highlight sweep built for fast educational and marketing clips.",
    descriptionAr: "تظليل حركي للكلمة النشطة مصمم للمقاطع التعليمية والتسويقية السريعة.",
    defaultDirection: "auto",
    arabicFontFamily: "Cairo",
    latinFontFamily: "Space Grotesk",
    style: {
      fontFamily: "Space Grotesk",
      fontSizePx: 54,
      colorHex: "#FFFFFF",
      strokeColorHex: "#111827",
      strokeWidthPx: 4,
      backgroundHex: "#111827B3",
      highlightColorHex: "#22C55E",
      positionYNorm: 0.74,
      maxCharsPerLine: 26,
      animationPreset: "pop",
    },
    safeZone: {
      insetLeftNorm: 0.08,
      insetRightNorm: 0.08,
      insetTopNorm: 0.12,
      insetBottomNorm: 0.14,
      anchorYNorm: 0.74,
      textAlign: "center",
    },
  }),
  freezeTemplate({
    id: "karaoke-glow",
    nameEn: "Karaoke Glow",
    nameAr: "كاريوكي متوهج",
    descriptionEn: "Word-synced karaoke emphasis ideal for podcasts, lyrics, and shorts.",
    descriptionAr: "إبراز متزامن كلمة بكلمة مثالي للبودكاست والمقاطع القصيرة.",
    defaultDirection: "auto",
    arabicFontFamily: "Noto Sans Arabic",
    latinFontFamily: "Plus Jakarta Sans",
    style: {
      fontFamily: "Plus Jakarta Sans",
      fontSizePx: 56,
      colorHex: "#E2E8F0",
      strokeColorHex: "#0F172A",
      strokeWidthPx: 5,
      highlightColorHex: "#F43F5E",
      positionYNorm: 0.76,
      maxCharsPerLine: 24,
      animationPreset: "karaoke",
    },
    safeZone: {
      insetLeftNorm: 0.08,
      insetRightNorm: 0.08,
      insetTopNorm: 0.12,
      insetBottomNorm: 0.14,
      anchorYNorm: 0.76,
      textAlign: "center",
    },
  }),
  freezeTemplate({
    id: "news-lower-third",
    nameEn: "News Lower Third",
    nameAr: "شريط إخباري سفلي",
    descriptionEn: "Broadcast lower-third caption band anchored to reading-direction start.",
    descriptionAr: "شريط إخباري احترافي يبدأ من حافة القراءة الصحيحة للعربية والإنجليزية.",
    defaultDirection: "rtl",
    arabicFontFamily: "Cairo",
    latinFontFamily: "DM Sans",
    style: {
      fontFamily: "Cairo",
      fontSizePx: 44,
      colorHex: "#FFFFFF",
      strokeColorHex: "#0F172A",
      strokeWidthPx: 1,
      backgroundHex: "#1E293BE6",
      highlightColorHex: "#EF4444",
      positionYNorm: 0.85,
      maxCharsPerLine: 40,
      animationPreset: "fade",
    },
    safeZone: {
      insetLeftNorm: 0.06,
      insetRightNorm: 0.06,
      insetTopNorm: 0.1,
      insetBottomNorm: 0.08,
      anchorYNorm: 0.85,
      textAlign: "start",
    },
  }),
]);

const TEMPLATE_BY_ID: Readonly<Record<string, CaptionTemplate>> = Object.freeze(
  Object.fromEntries(CAPTION_TEMPLATES.map((tpl) => [tpl.id, tpl])),
);

/** Look up a Studio caption style template by id. */
export function getCaptionTemplateById(id: string): CaptionTemplate | undefined {
  return Object.hasOwn(TEMPLATE_BY_ID, id) ? TEMPLATE_BY_ID[id] : undefined;
}

function resolveDirection(
  template: CaptionTemplate,
  options?: ApplyCaptionTemplateOptions,
): "rtl" | "ltr" {
  if (options?.direction === "rtl" || options?.direction === "ltr") {
    return options.direction;
  }
  if (options?.locale === "ar") {
    return "rtl";
  }
  if (options?.locale === "en") {
    return "ltr";
  }
  return template.defaultDirection === "rtl" ? "rtl" : "ltr";
}

function clampPositionY(requested: number | undefined, safeZone: CaptionSafeZone): number {
  const minY = safeZone.insetTopNorm;
  const maxY = 1 - safeZone.insetBottomNorm;
  const raw =
    requested === undefined || !Number.isFinite(requested) ? safeZone.anchorYNorm : requested;
  if (raw < minY) return minY;
  if (raw > maxY) return maxY;
  return raw;
}

function resolveScale(scale: number | undefined): number {
  if (scale === undefined || !Number.isFinite(scale) || scale <= 0) {
    return 1;
  }
  if (scale < 0.5) return 0.5;
  if (scale > 2.0) return 2.0;
  return scale;
}

/**
 * Purely derives a safe-zone-clamped, RTL/LTR-aware `RecipeCaptionStyle` from a template id.
 */
export function applyCaptionTemplate(
  templateId: CaptionTemplateId,
  options?: ApplyCaptionTemplateOptions,
): AppliedCaptionStyle {
  const template = getCaptionTemplateById(templateId);
  if (template === undefined) {
    throw new RangeError(`Unknown caption template id "${String(templateId)}".`);
  }
  const direction = resolveDirection(template, options);
  const scale = resolveScale(options?.fontSizeScale);
  const fontFamily = direction === "rtl" ? template.arabicFontFamily : template.latinFontFamily;
  const highlight =
    options?.highlightColorHex !== undefined && HEX_COLOR_REGEX.test(options.highlightColorHex)
      ? options.highlightColorHex
      : template.style.highlightColorHex;

  const style: RecipeCaptionStyle = Object.freeze({
    ...template.style,
    fontFamily,
    fontSizePx: Math.round(template.style.fontSizePx * scale),
    positionYNorm: clampPositionY(options?.positionYNorm, template.safeZone),
    ...(highlight !== undefined ? { highlightColorHex: highlight } : {}),
  });

  return Object.freeze({
    templateId: template.id,
    direction,
    style,
    safeZone: template.safeZone,
  });
}
