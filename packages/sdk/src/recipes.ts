import {
  AspectRatioPreset,
  type BrandKit,
  type EditingRecipe,
  FitMode,
  type RecipeCaptionStyle,
  type RecipeDuckingPreset,
  type RecipeSilencePreset,
  SCHEMA_VERSION,
} from "./timeline";

/** Maximum serialized UTF-8 payload size for an `EditingRecipe` (32 KiB). */
export const MAX_RECIPE_PAYLOAD_BYTES = 32_768;

/** Minimum allowed silence excision padding in milliseconds (`REQ-SEM-02`). */
export const MIN_SILENCE_PADDING_MS = 30;

/** Maximum allowed silence excision padding in milliseconds (`REQ-SEM-02`). */
export const MAX_SILENCE_PADDING_MS = 150;

/** Shareable recipe slug format (`muejam.com/r/<slug>`). */
export const RECIPE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

/** Strict `#RRGGBB` or `#RRGGBBAA` hexadecimal color format. */
export const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** Allowlisted cross-platform font families for recipes and brand kits. */
export const ALLOWED_FONT_IDS: readonly string[] = [
  "Inter",
  "Plus Jakarta Sans",
  "JetBrains Mono",
  "Space Grotesk",
  "Montserrat",
  "Roboto",
  "DM Sans",
  "Cairo",
  "Noto Sans Arabic",
  "Geist",
] as const;

const ALLOWED_FONT_SET: ReadonlySet<string> = new Set<string>(ALLOWED_FONT_IDS);
const ALLOWED_ANIMATION_PRESETS: ReadonlySet<string> = new Set<string>([
  "none",
  "pop",
  "karaoke",
  "fade",
]);
const ALLOWED_ASPECT_RATIOS: ReadonlySet<string> = new Set<string>(
  Object.values(AspectRatioPreset),
);
const ALLOWED_FIT_MODES: ReadonlySet<string> = new Set<string>(Object.values(FitMode));
const ALLOWED_BRAND_LOGO_MIMES: ReadonlySet<string> = new Set<string>(["image/png", "image/webp"]);

type ValidationResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly errors: readonly string[] };

function isLowSurrogateAt(value: string, index: number): boolean {
  if (index >= value.length) {
    return false;
  }
  const code = value.charCodeAt(index);
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Pure-JS UTF-8 byte length calculation safe for QuickJS-ng (no `TextEncoder`, no `Buffer`).
 * Counts UTF-16 code units and surrogate pairs into 1-, 2-, 3-, or 4-byte UTF-8 lengths.
 */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && isLowSurrogateAt(value, i + 1)) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validateNonEmpty(value: unknown, field: string, errors: string[]): void {
  if (!isNonEmptyString(value)) {
    errors.push(`${field} must be a non-empty string.`);
  }
}

function validateMinFinite(value: unknown, min: number, field: string, errors: string[]): void {
  if (!isFiniteNumber(value) || value < min) {
    errors.push(`${field} must be a finite number >= ${min}.`);
  }
}

function validateHexColor(value: unknown, field: string, errors: string[]): void {
  if (typeof value !== "string" || !HEX_COLOR_REGEX.test(value)) {
    errors.push(`${field} must be a valid #RRGGBB or #RRGGBBAA hex color.`);
  }
}

function validateOptionalHex(value: unknown, field: string, errors: string[]): void {
  if (value !== undefined) {
    validateHexColor(value, field, errors);
  }
}

function validateAllowedFont(value: unknown, field: string, errors: string[]): void {
  if (typeof value !== "string" || !ALLOWED_FONT_SET.has(value)) {
    errors.push(`${field} "${String(value)}" is not in ALLOWED_FONT_IDS.`);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function validateCaptionStyle(style: RecipeCaptionStyle, prefix: string, errors: string[]): void {
  if (!isPlainObject(style)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  validateAllowedFont(style.fontFamily, `${prefix}.fontFamily`, errors);
  if (!isFiniteNumber(style.fontSizePx) || style.fontSizePx <= 0) {
    errors.push(`${prefix}.fontSizePx must be a finite number > 0.`);
  }
  validateHexColor(style.colorHex, `${prefix}.colorHex`, errors);
  validateHexColor(style.strokeColorHex, `${prefix}.strokeColorHex`, errors);
  validateMinFinite(style.strokeWidthPx, 0, `${prefix}.strokeWidthPx`, errors);
  validateOptionalHex(style.backgroundHex, `${prefix}.backgroundHex`, errors);
  validateOptionalHex(style.highlightColorHex, `${prefix}.highlightColorHex`, errors);
  if (!isFiniteNumber(style.positionYNorm) || style.positionYNorm < 0 || style.positionYNorm > 1) {
    errors.push(`${prefix}.positionYNorm must be a finite number in [0, 1].`);
  }
  if (!Number.isSafeInteger(style.maxCharsPerLine) || style.maxCharsPerLine < 1) {
    errors.push(`${prefix}.maxCharsPerLine must be a safe integer >= 1.`);
  }
  if (!ALLOWED_ANIMATION_PRESETS.has(style.animationPreset)) {
    errors.push(`${prefix}.animationPreset "${String(style.animationPreset)}" is not supported.`);
  }
}

function validateDuckingPreset(ducking: RecipeDuckingPreset, errors: string[]): void {
  if (!isPlainObject(ducking)) {
    errors.push("ducking must be an object.");
    return;
  }
  if (typeof ducking.enabled !== "boolean") {
    errors.push("ducking.enabled must be a boolean.");
  }
  if (!isFiniteNumber(ducking.thresholdDb)) {
    errors.push("ducking.thresholdDb must be a finite number.");
  }
  validateMinFinite(ducking.ratio, 1, "ducking.ratio", errors);
  validateMinFinite(ducking.kneeWidthDb, 0, "ducking.kneeWidthDb", errors);
  validateMinFinite(ducking.attackMs, 0, "ducking.attackMs", errors);
  validateMinFinite(ducking.releaseMs, 0, "ducking.releaseMs", errors);
  validateMinFinite(ducking.lookaheadMs, 0, "ducking.lookaheadMs", errors);
}

function validateSilencePreset(silence: RecipeSilencePreset, errors: string[]): void {
  if (!isPlainObject(silence)) {
    errors.push("silence must be an object.");
    return;
  }
  if (typeof silence.enabled !== "boolean") {
    errors.push("silence.enabled must be a boolean.");
  }
  if (!isFiniteNumber(silence.thresholdDb)) {
    errors.push("silence.thresholdDb must be a finite number.");
  }
  validateMinFinite(silence.minSilenceDurationMs, 0, "silence.minSilenceDurationMs", errors);
  if (
    !isFiniteNumber(silence.paddingMs) ||
    silence.paddingMs < MIN_SILENCE_PADDING_MS ||
    silence.paddingMs > MAX_SILENCE_PADDING_MS
  ) {
    errors.push(
      `silence.paddingMs must be a finite number strictly in [${MIN_SILENCE_PADDING_MS}, ${MAX_SILENCE_PADDING_MS}].`,
    );
  }
}

function validateRecipePayloadSize(recipe: EditingRecipe, errors: string[]): void {
  try {
    const byteLength = utf8ByteLength(JSON.stringify(recipe));
    if (byteLength > MAX_RECIPE_PAYLOAD_BYTES) {
      errors.push(
        `recipe payload size (${byteLength} bytes) exceeds ${MAX_RECIPE_PAYLOAD_BYTES} bytes.`,
      );
    }
  } catch {
    errors.push("recipe must be JSON-serializable.");
  }
}

/**
 * Strictly validates an `EditingRecipe` without mutating or clamping any field.
 * Rejects out-of-range silence padding, disallowed fonts, invalid colors, and payloads > 32 KiB.
 */
export function validateEditingRecipe(recipe: EditingRecipe): ValidationResult {
  const errors: string[] = [];
  if (recipe.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion must equal ${SCHEMA_VERSION}.`);
  }
  if (typeof recipe.slug !== "string" || !RECIPE_SLUG_REGEX.test(recipe.slug)) {
    errors.push("slug must match /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.");
  }
  validateNonEmpty(recipe.name, "name", errors);
  validateNonEmpty(recipe.description, "description", errors);
  if (typeof recipe.isPublic !== "boolean") {
    errors.push("isPublic must be a boolean.");
  }
  if (!ALLOWED_ASPECT_RATIOS.has(recipe.targetAspect)) {
    errors.push(`targetAspect "${String(recipe.targetAspect)}" is not supported.`);
  }
  if (!ALLOWED_FIT_MODES.has(recipe.defaultFitMode)) {
    errors.push(`defaultFitMode "${String(recipe.defaultFitMode)}" is not supported.`);
  }
  validateCaptionStyle(recipe.captionStyle, "captionStyle", errors);
  validateDuckingPreset(recipe.ducking, errors);
  validateSilencePreset(recipe.silence, errors);
  validateRecipePayloadSize(recipe, errors);
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

function validateLogoAsset(logo: NonNullable<BrandKit["logoAsset"]>, errors: string[]): void {
  validateNonEmpty(logo.logoR2Key, "logoAsset.logoR2Key", errors);
  if (!ALLOWED_BRAND_LOGO_MIMES.has(logo.logoMimeType)) {
    errors.push(
      `logoAsset.logoMimeType "${String(logo.logoMimeType)}" must be "image/png" or "image/webp".`,
    );
  }
  if (!Number.isSafeInteger(logo.widthPx) || logo.widthPx < 1) {
    errors.push("logoAsset.widthPx must be a positive safe integer.");
  }
  if (!Number.isSafeInteger(logo.heightPx) || logo.heightPx < 1) {
    errors.push("logoAsset.heightPx must be a positive safe integer.");
  }
}

/**
 * Strictly validates a `BrandKit` (`REQ-DATA-03`), enforcing allowlisted fonts,
 * hex palette colors, and PNG/WebP-only raster logo assets (rejecting SVG).
 */
export function validateBrandKit(kit: BrandKit): ValidationResult {
  const errors: string[] = [];
  if (!isPlainObject(kit)) {
    return { ok: false, errors: ["brandKit must be an object."] };
  }
  validateNonEmpty(kit.id, "id", errors);
  validateNonEmpty(kit.ownerId, "ownerId", errors);
  validateNonEmpty(kit.name, "name", errors);
  if (isPlainObject(kit.palette)) {
    validateHexColor(kit.palette.primaryHex, "palette.primaryHex", errors);
    validateHexColor(kit.palette.secondaryHex, "palette.secondaryHex", errors);
    validateHexColor(kit.palette.accentHex, "palette.accentHex", errors);
    validateHexColor(kit.palette.backgroundHex, "palette.backgroundHex", errors);
    validateHexColor(kit.palette.textHex, "palette.textHex", errors);
  } else {
    errors.push("palette must be an object.");
  }
  if (isPlainObject(kit.fonts)) {
    validateAllowedFont(kit.fonts.headingFamily, "fonts.headingFamily", errors);
    validateAllowedFont(kit.fonts.bodyFamily, "fonts.bodyFamily", errors);
    validateAllowedFont(kit.fonts.captionFamily, "fonts.captionFamily", errors);
  } else {
    errors.push("fonts must be an object.");
  }
  validateCaptionStyle(kit.captionPreset, "captionPreset", errors);
  if (kit.logoAsset !== undefined) {
    if (isPlainObject(kit.logoAsset)) {
      validateLogoAsset(kit.logoAsset, errors);
    } else {
      errors.push("logoAsset must be an object.");
    }
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
