import { type Credits, credits } from "./flicks";

export const TOOL_IDS = [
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
] as const;

export type ToolId = (typeof TOOL_IDS)[number];

export type ToolCategory = "editor" | "writing" | "audio" | "visual" | "automation";

export interface ToolDescriptor {
  readonly id: ToolId;
  readonly category: ToolCategory;
  readonly routePath: string;
  readonly labelEn: string;
  readonly labelAr: string;
  readonly descriptionEn: string;
  readonly descriptionAr: string;
  readonly estimatedCredits: Credits;
  readonly supportsArabicRtl: boolean;
}

function makeTool(
  id: ToolId,
  category: ToolCategory,
  routePath: string,
  labelEn: string,
  labelAr: string,
  descriptionEn: string,
  descriptionAr: string,
  estimatedCreditsRaw: number,
): ToolDescriptor {
  return Object.freeze({
    id,
    category,
    routePath,
    labelEn,
    labelAr,
    descriptionEn,
    descriptionAr,
    estimatedCredits: credits(estimatedCreditsRaw),
    supportsArabicRtl: true,
  });
}

/** Exact 11-entry Studio tools registry with Arabic/English copy and credit estimates. */
export const TOOLS_REGISTRY: readonly ToolDescriptor[] = Object.freeze([
  makeTool(
    "video-studio",
    "editor",
    "/studio",
    "Video Studio",
    "استوديو الفيديو",
    "Full non-linear WebGPU/WebCodecs timeline editor with exact Flicks timing.",
    "محرر فيديو متكامل على المتصفح بتوقيت دقيق ومعالجة رسومية سريعة.",
    0,
  ),
  makeTool(
    "script-writer",
    "writing",
    "/tools/script-writer",
    "Script Writer",
    "كاتب السكربت",
    "Generate structured Arabic and English hooks, scenes, and voiceover scripts.",
    "كتابة سكربتات احترافية بالعربية والإنجليزية مع تقسيم المشاهد والخطافات.",
    10,
  ),
  makeTool(
    "tts-voiceover",
    "audio",
    "/tools/tts-voiceover",
    "Voiceover Studio",
    "التعليق الصوتي",
    "Synthesize natural Arabic and multilingual studio voiceovers directly to timeline.",
    "توليد تعليق صوتي طبيعي بالعربية ولغات متعددة وإضافته مباشرة للتايملاين.",
    20,
  ),
  makeTool(
    "stt-transcript",
    "audio",
    "/tools/stt-transcript",
    "Speech Transcript",
    "التفريغ الصوتي",
    "Transcribe audio and video with word-level Flicks timestamps for text-based editing.",
    "تحويل الصوت والفيديو إلى نص بتوقيت دقيق لكل كلمة لتسهيل المونتاج النصي.",
    15,
  ),
  makeTool(
    "ai-image",
    "visual",
    "/tools/ai-image",
    "AI Image",
    "توليد الصور",
    "Create custom B-roll illustrations and editorial visuals matched to project aspect.",
    "إنشاء صور ومشاهد بصرية مخصصة متوافقة مع أبعاد مشروعك وأسلوبه.",
    25,
  ),
  makeTool(
    "thumbnail-studio",
    "visual",
    "/tools/thumbnail-studio",
    "Thumbnail Studio",
    "استوديو المصغرات",
    "Design high-CTR YouTube, Shorts, and social thumbnails with Arabic typography.",
    "تصميم صور مصغرة عالية النقر ليوتيوب والشورتس بخطوط عربية متقنة.",
    15,
  ),
  makeTool(
    "motion-scenes",
    "visual",
    "/tools/motion-scenes",
    "Motion Scenes",
    "مشاهد الموشن",
    "Assemble animated callouts, charts, and lower-thirds from 6 curated motion packs.",
    "تركيب مشاهد موشن وبطاقات متحركة من 6 حزم مصممة مسبقاً.",
    20,
  ),
  makeTool(
    "content-audit",
    "automation",
    "/tools/content-audit",
    "Content Audit",
    "فحص المحتوى",
    "Audit pacing, safe zones, loudness, and retention hooks before publishing.",
    "فحص الإيقاع ومناطق الأمان ومستوى الصوت قبل النشر.",
    10,
  ),
  makeTool(
    "auto-captions",
    "automation",
    "/tools/auto-captions",
    "Auto Captions",
    "الترجمة التلقائية",
    "Generate RTL Arabic and English animated captions with curated style templates.",
    "توليد ترجمة تلقائية متحركة بالعربية والإنجليزية بقوالب احترافية.",
    15,
  ),
  makeTool(
    "stock-sfx",
    "audio",
    "/tools/stock-sfx",
    "Stock & SFX",
    "المكتبة والمؤثرات الصوتية",
    "Search licensed B-roll clips, ambient beds, and crisp sound effects.",
    "البحث في مكتبة المقاطع والخلفيات والمؤثرات الصوتية المرخصة.",
    5,
  ),
  makeTool(
    "ai-director",
    "automation",
    "/tools/ai-director",
    "AI Director",
    "المخرج الذكي",
    "Plan multi-step rough cuts, B-roll pacing, and captions inside the Code Mode sandbox.",
    "تخطيط المونتاج وتنسيق اللقطات والترجمة تلقائياً عبر المخرج الذكي.",
    30,
  ),
]);

const TOOL_BY_ID: Readonly<Record<string, ToolDescriptor>> = Object.freeze(
  Object.fromEntries(TOOLS_REGISTRY.map((tool) => [tool.id, tool])),
);

/** Look up a Studio tool descriptor by its canonical id. */
export function getToolById(id: string): ToolDescriptor | undefined {
  return Object.hasOwn(TOOL_BY_ID, id) ? TOOL_BY_ID[id] : undefined;
}

/** List Studio tools belonging to a given category. */
export function listToolsByCategory(category: ToolCategory): readonly ToolDescriptor[] {
  return Object.freeze(TOOLS_REGISTRY.filter((tool) => tool.category === category));
}

/**
 * Pure QuickJS-safe href builder for navigating to a Studio tool with optional query parameters.
 */
export function buildToolHref(
  id: ToolId,
  query?: Readonly<Record<string, string | number | boolean | undefined>>,
): string {
  const tool = getToolById(id);
  if (tool === undefined) {
    throw new RangeError(`Unknown tool id "${String(id)}".`);
  }
  if (query === undefined) {
    return tool.routePath;
  }
  const keys = Object.keys(query).sort();
  const pairs: string[] = [];
  for (const key of keys) {
    const val = query[key];
    if (val === undefined) continue;
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`);
  }
  return pairs.length === 0 ? tool.routePath : `${tool.routePath}?${pairs.join("&")}`;
}
