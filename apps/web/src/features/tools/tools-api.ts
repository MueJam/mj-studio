import { TOOLS_REGISTRY, type ToolCategory, type ToolDescriptor, type ToolId } from "@muejam/sdk";
import { assertSafeInternalPath } from "../../routes/hard-navigation";

export type ToolJobKind =
  | "script_gen"
  | "image_gen"
  | "sfx_mint"
  | "vision_analyze"
  | "caption_translate";

export type ToolJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface ToolJobItem {
  readonly id: string;
  readonly kind: ToolJobKind;
  readonly status: ToolJobStatus;
  readonly estimatedCredits: number;
  readonly actualCredits: number | null;
  readonly attachedProjectId: string | null;
  readonly outputJson: Readonly<Record<string, unknown>> | null;
  readonly errorCode: string | null;
  readonly createdAtMs: number;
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
  readonly options?: ReadonlyArray<{
    readonly value: string;
    readonly labelEn: string;
    readonly labelAr: string;
  }>;
}

export const TOOL_JOB_KIND_BY_ID: Readonly<Record<ToolId, ToolJobKind>> = Object.freeze({
  "video-studio": "script_gen",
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

const PROMPT_FIELD: ToolFieldSpec = {
  name: "prompt",
  labelEn: "Creative brief",
  labelAr: "الوصف الإبداعي",
  kind: "textarea",
  placeholderEn: "Describe the outcome, audience, and pacing...",
  placeholderAr: "صف النتيجة المطلوبة والجمهور والإيقاع...",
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
        name: "sourceUrl",
        labelEn: "Project asset or media reference",
        labelAr: "مرجع الوسائط في المشروع",
        kind: "text",
        placeholderEn: "asset-id or clip name",
        placeholderAr: "معرّف الوسائط أو اسم المقطع",
        required: true,
        defaultValue: "",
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
        name: "sourceUrl",
        labelEn: "Clip reference",
        labelAr: "مرجع المقطع",
        kind: "text",
        required: true,
        defaultValue: "",
      },
      LANG_FIELD,
    ],
    "stock-sfx": [
      {
        name: "query",
        labelEn: "Search keywords",
        labelAr: "كلمات البحث",
        kind: "text",
        placeholderEn: "whoosh, studio ambience, cairo skyline",
        placeholderAr: "مؤثر صوتي، خلفية هادئة، القاهرة",
        required: true,
        defaultValue: "",
      },
      DURATION_FIELD,
    ],
    "ai-director": [PROMPT_FIELD, ASPECT_FIELD, DURATION_FIELD, LANG_FIELD],
  },
);

export function filterTools(
  tools: readonly ToolDescriptor[],
  category: ToolCategory | "all",
  query: string,
): readonly ToolDescriptor[] {
  const needle = query.trim().toLowerCase();
  return tools.filter((tool) => {
    if (category !== "all" && tool.category !== category) return false;
    if (needle.length === 0) return true;
    return (
      tool.id.toLowerCase().includes(needle) ||
      tool.labelEn.toLowerCase().includes(needle) ||
      tool.labelAr.toLowerCase().includes(needle) ||
      tool.descriptionEn.toLowerCase().includes(needle) ||
      tool.descriptionAr.toLowerCase().includes(needle)
    );
  });
}

export function buildDefaultToolInput(toolId: ToolId): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of TOOL_FIELD_SCHEMAS[toolId]) {
    out[field.name] = field.defaultValue;
  }
  return out;
}

export function buildStudioProjectHref(projectId?: string | null): string {
  const raw =
    projectId && projectId.trim().length > 0
      ? `/studio/${encodeURIComponent(projectId.trim())}`
      : "/studio";
  return assertSafeInternalPath(raw);
}

export function getToolWorkspaceHref(toolId: ToolId): string {
  const tool = TOOLS_REGISTRY.find((entry) => entry.id === toolId);
  return tool ? assertSafeInternalPath(tool.routePath) : "/tools";
}

export async function estimateToolJob(
  toolId: ToolId,
  inputJson: Readonly<Record<string, unknown>>,
): Promise<number> {
  const kind = TOOL_JOB_KIND_BY_ID[toolId];
  const response = await fetch("/api/tools/jobs/estimate", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, inputJson }),
  });
  if (!response.ok) throw new Error("Failed to estimate tool credits.");
  const data = (await response.json()) as { estimatedCredits?: unknown };
  return typeof data.estimatedCredits === "number" ? data.estimatedCredits : 0;
}

export async function runToolJob(
  toolId: ToolId,
  inputJson: Readonly<Record<string, unknown>>,
): Promise<ToolJobItem> {
  const kind = TOOL_JOB_KIND_BY_ID[toolId];
  const response = await fetch("/api/tools/jobs/run", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind, inputJson }),
  });
  if (!response.ok) {
    throw new Error(response.status === 402 ? "Insufficient credits." : "Tool run failed.");
  }
  const data = (await response.json()) as { job: ToolJobItem };
  return data.job;
}

export async function listToolJobs(limit = 20): Promise<readonly ToolJobItem[]> {
  const response = await fetch(`/api/tools/jobs?limit=${encodeURIComponent(String(limit))}`, {
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Failed to load tool jobs.");
  const data = (await response.json()) as { jobs?: readonly ToolJobItem[] };
  return data.jobs ?? [];
}

export async function attachJobToProject(jobId: string, projectId: string): Promise<ToolJobItem> {
  const response = await fetch(`/api/tools/jobs/${encodeURIComponent(jobId)}/attach-project`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ projectId }),
  });
  if (!response.ok) throw new Error("Failed to attach job to project.");
  const data = (await response.json()) as { job: ToolJobItem };
  return data.job;
}
