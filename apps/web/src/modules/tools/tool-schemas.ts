import type { ToolCategory, ToolDescriptor, ToolId } from "@muejam/sdk";
import type { ToolsCopy } from "./tools-copy";

export type ToolAvailability = "live" | "beta";
export type CloudToolId = Exclude<ToolId, "video-studio">;
export type ToolJobKind =
  | "script_gen"
  | "image_gen"
  | "sfx_mint"
  | "vision_analyze"
  | "caption_translate";

export const MAX_LOCAL_MEDIA_BYTES = 250 * 1024 * 1024;
export const ALLOWED_MEDIA_EXTENSIONS = new Set([
  "mp4",
  "mov",
  "webm",
  "mp3",
  "wav",
  "m4a",
  "aac",
  "ogg",
]);

/** Kept in sync with `apps/edge-api/src/egress/url-policy.ts` STOCK_EGRESS_HOSTS. */
export const ALLOWED_STOCK_HOSTS: ReadonlySet<string> = new Set([
  "api.pexels.com",
  "images.pexels.com",
  "videos.pexels.com",
  "pixabay.com",
  "api.pixabay.com",
  "cdn.pixabay.com",
]);

export const TOOL_STATUS_BY_ID: Readonly<Record<ToolId, ToolAvailability>> = Object.freeze({
  "video-studio": "live",
  "script-writer": "beta",
  "tts-voiceover": "beta",
  "stt-transcript": "beta",
  "ai-image": "beta",
  "thumbnail-studio": "beta",
  "motion-scenes": "beta",
  "content-audit": "beta",
  "auto-captions": "beta",
  "stock-sfx": "beta",
  "ai-director": "beta",
});

/** Excludes `video-studio` so the local Live editor never calls `/api/tools/*`. */
export const CLOUD_TOOL_JOB_KIND: Readonly<Record<CloudToolId, ToolJobKind>> = Object.freeze({
  "script-writer": "script_gen",
  "tts-voiceover": "sfx_mint",
  "stt-transcript": "caption_translate",
  "ai-image": "image_gen",
  "thumbnail-studio": "image_gen",
  "motion-scenes": "script_gen",
  "content-audit": "vision_analyze",
  "auto-captions": "caption_translate",
  "stock-sfx": "sfx_mint",
  "ai-director": "script_gen",
});

export function getCloudToolJobKind(toolId: ToolId): ToolJobKind | null {
  return toolId === "video-studio" ? null : CLOUD_TOOL_JOB_KIND[toolId];
}

export interface ToolFieldOption {
  readonly value: string;
  readonly labelEn: string;
  readonly labelAr: string;
}

export interface ToolFieldSpec {
  readonly name: string;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly kind: "text" | "textarea" | "select" | "number";
  readonly placeholderEn?: string;
  readonly placeholderAr?: string;
  readonly required?: boolean;
  readonly defaultValue: string;
  readonly supportsLocalFileRef?: boolean;
  readonly options?: readonly ToolFieldOption[];
}

const PROMPT_FIELD: ToolFieldSpec = {
  name: "prompt",
  labelEn: "Creative brief",
  labelAr: "الوصف الإبداعي",
  kind: "textarea",
  placeholderEn: "Describe the goal, audience, and pacing…",
  placeholderAr: "صف الهدف والجمهور والإيقاع…",
  required: true,
  defaultValue: "",
};

const LANG_FIELD: ToolFieldSpec = {
  name: "language",
  labelEn: "Language",
  labelAr: "اللغة",
  kind: "select",
  defaultValue: "ar",
  options: [
    { value: "ar", labelEn: "Arabic (RTL)", labelAr: "العربية (RTL)" },
    { value: "en", labelEn: "English (LTR)", labelAr: "الإنجليزية (LTR)" },
    { value: "bilingual", labelEn: "Bilingual AR/EN", labelAr: "ثنائي اللغة" },
  ],
};

const ASPECT_FIELD: ToolFieldSpec = {
  name: "aspectRatio",
  labelEn: "Aspect ratio",
  labelAr: "نسبة الأبعاد",
  kind: "select",
  defaultValue: "16:9",
  options: [
    { value: "16:9", labelEn: "16:9 Landscape", labelAr: "16:9 أفقي" },
    { value: "9:16", labelEn: "9:16 Vertical", labelAr: "9:16 عمودي" },
    { value: "1:1", labelEn: "1:1 Square", labelAr: "1:1 مربع" },
  ],
};

const DURATION_FIELD: ToolFieldSpec = {
  name: "durationSec",
  labelEn: "Target duration (seconds)",
  labelAr: "المدة المستهدفة (ثوانٍ)",
  kind: "number",
  defaultValue: "30",
};

const TONE_FIELD: ToolFieldSpec = {
  name: "tone",
  labelEn: "Tone",
  labelAr: "الأسلوب",
  kind: "select",
  defaultValue: "editorial",
  options: [
    { value: "editorial", labelEn: "Editorial", labelAr: "تحريري" },
    { value: "energetic", labelEn: "Energetic", labelAr: "حيوي" },
    { value: "educational", labelEn: "Educational", labelAr: "تعليمي" },
  ],
};

export const TOOL_FIELD_SCHEMAS: Readonly<Record<ToolId, readonly ToolFieldSpec[]>> = Object.freeze(
  {
    "video-studio": [],
    "script-writer": [PROMPT_FIELD, LANG_FIELD, DURATION_FIELD, TONE_FIELD],
    "tts-voiceover": [PROMPT_FIELD, LANG_FIELD, TONE_FIELD],
    "stt-transcript": [
      {
        name: "sourceRef",
        labelEn: "Project media reference",
        labelAr: "مرجع الوسائط في المشروع",
        kind: "text",
        placeholderEn: "clip-name.mp4 or asset ID",
        placeholderAr: "اسم المقطع أو معرّف الأصل",
        required: true,
        defaultValue: "",
        supportsLocalFileRef: true,
      },
      LANG_FIELD,
    ],
    "ai-image": [PROMPT_FIELD, ASPECT_FIELD, TONE_FIELD],
    "thumbnail-studio": [
      {
        name: "headline",
        labelEn: "Thumbnail headline",
        labelAr: "عنوان الصورة المصغرة",
        kind: "text",
        placeholderEn: "Short high-CTR hook",
        placeholderAr: "عنوان قصير جذاب",
        required: true,
        defaultValue: "",
      },
      PROMPT_FIELD,
      ASPECT_FIELD,
    ],
    "motion-scenes": [PROMPT_FIELD, ASPECT_FIELD, DURATION_FIELD],
    "content-audit": [
      {
        name: "targetPlatform",
        labelEn: "Platform",
        labelAr: "المنصة",
        kind: "select",
        defaultValue: "youtube",
        options: [
          { value: "youtube", labelEn: "YouTube", labelAr: "يوتيوب" },
          { value: "shorts", labelEn: "Shorts / Reels", labelAr: "شورتس / ريلز" },
          { value: "linkedin", labelEn: "LinkedIn", labelAr: "لينكدإن" },
        ],
      },
      PROMPT_FIELD,
    ],
    "auto-captions": [
      {
        name: "sourceRef",
        labelEn: "Clip reference",
        labelAr: "مرجع المقطع",
        kind: "text",
        placeholderEn: "clip-name.mp4 or asset ID",
        placeholderAr: "اسم المقطع أو معرّف الأصل",
        required: true,
        defaultValue: "",
        supportsLocalFileRef: true,
      },
      LANG_FIELD,
    ],
    "stock-sfx": [
      {
        name: "query",
        labelEn: "Search keywords",
        labelAr: "كلمات البحث",
        kind: "text",
        placeholderEn: "whoosh, ambience, skyline",
        placeholderAr: "مؤثر صوتي، خلفية هادئة، أفق",
        required: true,
        defaultValue: "",
      },
      DURATION_FIELD,
    ],
    "ai-director": [PROMPT_FIELD, ASPECT_FIELD, DURATION_FIELD, LANG_FIELD],
  },
);

export function buildDefaultToolInput(toolId: ToolId): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of TOOL_FIELD_SCHEMAS[toolId]) out[field.name] = field.defaultValue;
  return out;
}

export function filterTools(
  tools: readonly ToolDescriptor[],
  category: ToolCategory | "all",
  query: string,
): readonly ToolDescriptor[] {
  const needle = query.trim().toLowerCase();
  return tools.filter((tool) => {
    if (category !== "all" && tool.category !== category) return false;
    if (!needle) return true;
    return [tool.id, tool.labelEn, tool.labelAr, tool.descriptionEn, tool.descriptionAr].some(
      (part) => part.toLowerCase().includes(needle),
    );
  });
}

function validateSingleField(field: ToolFieldSpec, raw: string, copy: ToolsCopy): string | null {
  const trimmed = raw.trim();
  if (field.required && trimmed.length === 0) return copy.requiredFieldError;
  if (field.kind === "number" && trimmed.length > 0) {
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 1 || num > 600) return copy.invalidNumberError;
  }
  return null;
}

export function validateToolInput(
  toolId: ToolId,
  values: Readonly<Record<string, string>>,
  copy: ToolsCopy,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of TOOL_FIELD_SCHEMAS[toolId]) {
    const msg = validateSingleField(field, values[field.name] ?? "", copy);
    if (msg) errors[field.name] = msg;
  }
  return errors;
}

export function validateLocalMediaFile(file: {
  readonly name: string;
  readonly size: number;
  readonly type: string;
}): { readonly ok: true; readonly reference: string } | { readonly ok: false } {
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > MAX_LOCAL_MEDIA_BYTES) {
    return { ok: false };
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const hasAllowedMime = file.type.startsWith("audio/") || file.type.startsWith("video/");
  if (!ALLOWED_MEDIA_EXTENSIONS.has(ext) && !hasAllowedMime) return { ok: false };
  const safeName = file.name.replace(/[^\w.\- ()\u0600-\u06FF]/g, "_").slice(0, 120);
  return { ok: true, reference: safeName || "media-file" };
}

export function isSafePreviewUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
    return ALLOWED_STOCK_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Isolates shared ToolJobKind history by inputJson.toolId with legacy fallback. */
export function matchesToolHistory(
  job: { readonly kind: ToolJobKind; readonly inputJson: Readonly<Record<string, unknown>> },
  toolId: ToolId,
): boolean {
  const expectedKind = getCloudToolJobKind(toolId);
  if (expectedKind === null || job.kind !== expectedKind) return false;
  const tagged = job.inputJson.toolId;
  return typeof tagged === "string" ? tagged === toolId : true;
}
