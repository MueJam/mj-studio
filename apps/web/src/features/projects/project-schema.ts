import { type ComponentDefinition, MAX_FLICKS_INT53, validateComponentLibrary } from "@muejam/sdk";
import { z } from "zod";
import {
  MAX_BOOKMARKS,
  MAX_PROJECT_BIN_ITEMS,
  MAX_PROJECT_TRACKS,
  MAX_TRACK_ITEMS,
  MAX_WAVEFORM_POINTS,
  PROJECT_SCHEMA_VERSION,
} from "./project-schema-constants";

export {
  MAX_BOOKMARKS,
  MAX_PROJECT_BIN_ITEMS,
  MAX_PROJECT_IMPORT_BYTES,
  MAX_PROJECT_TRACKS,
  MAX_TRACK_ITEMS,
  MAX_WAVEFORM_POINTS,
  PROJECT_SCHEMA_VERSION,
  PROJECT_SCHEMA_VERSION_V1,
} from "./project-schema-constants";

const SAFE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;

export const projectIdSchema = z.string().regex(SAFE_ID_RE, "Invalid project id");
const idSchema = z.string().regex(SAFE_ID_RE, "Invalid identifier");

const flicksSchema = z
  .number()
  .refine(
    (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_FLICKS_INT53,
    "Flicks must be a non-negative int53 integer",
  );

const positiveFlicksSchema = flicksSchema.refine((value) => value > 0, "Duration must be positive");

const timestampSchema = z
  .number()
  .refine(
    (value) => Number.isSafeInteger(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER,
    "Timestamp must be a non-negative safe integer",
  );

const waveformSchema = z.array(z.number().finite().min(0).max(1)).max(MAX_WAVEFORM_POINTS);

const finiteNumberSchema = z.number().finite();
const unitNumberSchema = finiteNumberSchema.min(0).max(1);
const fitModeSchema = z.enum(["contain", "cover", "native"]);
const colorSpaceSchema = z.enum(["rec709", "bt2020_pq", "bt2020_hlg"]);

export const transformViewSchema = z
  .object({
    positionNorm: z.object({ xNorm: finiteNumberSchema, yNorm: finiteNumberSchema }).strict(),
    anchorNorm: z.object({ xNorm: unitNumberSchema, yNorm: unitNumberSchema }).strict(),
    scale: z.object({ x: finiteNumberSchema, y: finiteNumberSchema }).strict(),
    rotationRad: finiteNumberSchema,
    fitMode: fitModeSchema,
    opacityNorm: unitNumberSchema,
  })
  .strict();

export const anchorViewSchema = z
  .object({
    clipId: idSchema,
    sourcePtsFlicks: flicksSchema,
  })
  .strict();

export const storedBinItemSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(80),
    kind: z.enum(["video", "image", "audio", "caption"]),
    durationFlicks: positiveFlicksSchema,
    fitMode: fitModeSchema,
    speedMultiplier: z.number().finite().min(0.0625).max(64),
    assetId: z.string().regex(SHA256_RE).optional(),
    fileName: z.string().min(1).max(255).optional(),
    mimeType: z.string().min(1).max(120).optional(),
    widthPx: z.number().int().positive().max(16_384).optional(),
    heightPx: z.number().int().positive().max(16_384).optional(),
    hasAudio: z.boolean().optional(),
    waveform: waveformSchema.optional(),
    proxyStatus: z.enum(["none", "written", "skipped"]).optional(),
  })
  .strict();

export const timelineItemSchema = z
  .object({
    id: idSchema,
    kind: z.enum(["clip", "gap"]),
    label: z.string().trim().min(1).max(120),
    startFlicks: flicksSchema,
    durationFlicks: positiveFlicksSchema,
    peaks: waveformSchema.optional(),
    sourceId: idSchema.optional(),
    mediaKind: z.enum(["video", "image", "audio", "vector", "caption", "generator"]).optional(),
    assetId: z.string().regex(SHA256_RE).optional(),
    masterWidthPx: z.number().int().positive().max(16_384).optional(),
    masterHeightPx: z.number().int().positive().max(16_384).optional(),
    sourceInFlicks: flicksSchema.optional(),
    speedMultiplier: z.number().finite().min(0.0625).max(64).optional(),
    gainLinear: z.number().finite().min(0).max(16).optional(),
    audioMuted: z.boolean().optional(),
    hasEmbeddedAudio: z.boolean().optional(),
    sampleRateHz: z.number().int().positive().max(384_000).optional(),
    audioRole: z.enum(["voice", "music", "other"]).optional(),
    colorSpace: colorSpaceSchema.optional(),
    transform: transformViewSchema.optional(),
    anchor: anchorViewSchema.optional(),
    captionText: z.string().trim().min(1).max(4_096).optional(),
    captionFontFamily: z.string().trim().min(1).max(128).optional(),
    captionFontSizePx: z.number().finite().positive().max(1_024).optional(),
  })
  .strict()
  .superRefine((item, ctx) => {
    const end = item.startFlicks + item.durationFlicks;
    if (!Number.isSafeInteger(end) || end > MAX_FLICKS_INT53) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Timeline item end exceeds int53 Flicks",
        path: ["startFlicks"],
      });
    }
  });

export const timelineTrackSchema = z
  .object({
    trackId: idSchema,
    kind: z.enum(["main", "overlay", "audio", "caption"]),
    label: z.string().trim().min(1).max(80),
    items: z.array(timelineItemSchema).max(MAX_TRACK_ITEMS),
    muted: z.boolean().optional(),
    locked: z.boolean().optional(),
    hidden: z.boolean().optional(),
  })
  .strict();

export const timelineViewModelSchema = z
  .object({
    durationFlicks: flicksSchema,
    fpsNum: z.number().int().positive().max(240),
    fpsDen: z.number().int().positive().max(10_001),
    tracks: z.array(timelineTrackSchema).max(MAX_PROJECT_TRACKS),
    widthPx: z.number().int().positive().max(16_384).optional(),
    heightPx: z.number().int().positive().max(16_384).optional(),
    colorSpace: colorSpaceSchema.optional(),
    audioSampleRateHz: z.number().int().positive().max(384_000).optional(),
  })
  .strict()
  .superRefine((timeline, ctx) => {
    const trackIds = new Set<string>();
    const itemIds = new Set<string>();
    for (const track of timeline.tracks) {
      if (trackIds.has(track.trackId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate track id: ${track.trackId}`,
          path: ["tracks"],
        });
      }
      trackIds.add(track.trackId);
      for (const item of track.items) {
        if (itemIds.has(item.id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Duplicate timeline item id: ${item.id}`,
            path: ["tracks"],
          });
        }
        itemIds.add(item.id);
      }
    }
  });

export const bookmarkSchema = z
  .object({
    id: idSchema,
    flicks: flicksSchema,
    label: z.string().trim().min(1).max(80).optional(),
    colorIndex: z.number().int().min(0).max(5).optional(),
  })
  .strict();

export const audioDuckingSchema = z
  .object({
    enabled: z.boolean(),
    thresholdDb: z.number().finite().min(-60).max(0),
    ratio: z.number().finite().min(1).max(20),
    attackMs: z.number().finite().min(1).max(250),
    releaseMs: z.number().finite().min(10).max(2_000),
    lookaheadMs: z.number().finite().min(0).max(200),
  })
  .strict();

export const projectDocumentSchema = z
  .object({
    schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
    id: projectIdSchema,
    title: z.string().trim().min(1).max(80),
    createdAtMs: timestampSchema,
    updatedAtMs: timestampSchema,
    timeline: timelineViewModelSchema,
    binItems: z.array(storedBinItemSchema).max(MAX_PROJECT_BIN_ITEMS),
    bookmarks: z.array(bookmarkSchema).max(MAX_BOOKMARKS).optional(),
    audioDucking: audioDuckingSchema.optional(),
    components: z.array(z.custom<ComponentDefinition>()).max(100).optional(),
  })
  .strict()
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: cross-field project invariants
  .superRefine((doc, ctx) => {
    if (doc.components !== undefined) {
      const componentResult = validateComponentLibrary(doc.components);
      if (!componentResult.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: componentResult.errors[0] ?? "Invalid component library",
          path: ["components"],
        });
      }
    }
    const ids = new Set<string>();
    for (const item of doc.binItems) {
      if (ids.has(item.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate bin item id: ${item.id}`,
          path: ["binItems"],
        });
      }
      ids.add(item.id);
    }
    const bookmarkIds = new Set<string>();
    for (const bookmark of doc.bookmarks ?? []) {
      if (bookmarkIds.has(bookmark.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate bookmark id: ${bookmark.id}`,
          path: ["bookmarks"],
        });
      }
      bookmarkIds.add(bookmark.id);
    }
  });

export type StoredBinItem = z.infer<typeof storedBinItemSchema>;
export type ProjectDocumentInput = z.infer<typeof projectDocumentSchema>;
