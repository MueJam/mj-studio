import { MAX_FLICKS_INT53 } from "@muejam/sdk";
import { z } from "zod";

export const PROJECT_SCHEMA_VERSION = 1 as const;
export const MAX_PROJECT_IMPORT_BYTES = 262_144;
export const MAX_PROJECT_BIN_ITEMS = 500;
export const MAX_PROJECT_TRACKS = 32;
export const MAX_TRACK_ITEMS = 1_000;
export const MAX_WAVEFORM_POINTS = 256;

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

export const storedBinItemSchema = z
  .object({
    id: idSchema,
    title: z.string().trim().min(1).max(80),
    kind: z.enum(["video", "image", "audio", "caption"]),
    durationFlicks: positiveFlicksSchema,
    fitMode: z.enum(["contain", "cover", "native"]),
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
  })
  .strict();

export const timelineViewModelSchema = z
  .object({
    durationFlicks: flicksSchema,
    fpsNum: z.number().int().positive().max(240),
    fpsDen: z.number().int().positive().max(10_001),
    tracks: z.array(timelineTrackSchema).max(MAX_PROJECT_TRACKS),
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

export const projectDocumentSchema = z
  .object({
    schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
    id: projectIdSchema,
    title: z.string().trim().min(1).max(80),
    createdAtMs: timestampSchema,
    updatedAtMs: timestampSchema,
    timeline: timelineViewModelSchema,
    binItems: z.array(storedBinItemSchema).max(MAX_PROJECT_BIN_ITEMS),
  })
  .strict()
  .superRefine((doc, ctx) => {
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
  });

export type StoredBinItem = z.infer<typeof storedBinItemSchema>;
export type ProjectDocumentInput = z.infer<typeof projectDocumentSchema>;
