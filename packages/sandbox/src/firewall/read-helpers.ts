import type {
  ISdkTimelineReadView,
  PlayheadSnapshot,
  ProjectSummary,
  SelectionSnapshot,
} from "@muejam/sdk";
import { z } from "zod";
import { FirewallError } from "./errors";
import { deepFreezeJson } from "./spend-quote";

const MAX_DIRECT_READ_ITEMS = 10_000;
const MAX_ID_CHARS = 128;

const ID = z.string().min(1).max(MAX_ID_CHARS);
const SAFE_INT = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const POSITIVE_INT = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const summarySchema = z.object({
  projectId: ID,
  revision: SAFE_INT,
  widthPx: POSITIVE_INT,
  heightPx: POSITIVE_INT,
  fpsNum: POSITIVE_INT,
  fpsDen: POSITIVE_INT,
  colorSpace: z.enum(["rec709", "bt2020_pq", "bt2020_hlg"]),
  durationFlicks: SAFE_INT,
  trackCount: SAFE_INT,
  clipCount: SAFE_INT,
});

const selectionSchema = z.object({
  selectedClipIds: z.array(ID).max(MAX_DIRECT_READ_ITEMS),
  selectedTrackId: ID.optional(),
  rangeStartFlicks: SAFE_INT.optional(),
  rangeEndFlicks: SAFE_INT.optional(),
});

const playheadSchema = z.object({
  playheadFlicks: SAFE_INT,
  frameIndex: SAFE_INT,
  fpsNum: POSITIVE_INT,
  fpsDen: POSITIVE_INT,
});

export interface DirectCodeModeReadHelpers {
  getSummary(): ProjectSummary;
  getSelection(): SelectionSnapshot;
  getPlayheadFrame(): PlayheadSnapshot;
}

function readValidated<T>(read: () => unknown, schema: z.ZodTypeAny, label: string): T {
  let raw: unknown;
  try {
    raw = read();
  } catch (error) {
    throw new FirewallError("invalid_request", `Host ${label} read failed.`, { cause: error });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new FirewallError("invalid_request", `Host ${label} result failed validation.`);
  }
  return deepFreezeJson(parsed.data as T);
}

/** Creates the three direct synchronous read helpers over a host timeline read view. */
export function createDirectReadHelpers(host: ISdkTimelineReadView): DirectCodeModeReadHelpers {
  if (host === null || typeof host !== "object") {
    throw new FirewallError(
      "invalid_request",
      "Direct read helpers require a valid timeline view.",
    );
  }
  return {
    getSummary: () =>
      readValidated<ProjectSummary>(() => host.getSummary(), summarySchema, "getSummary"),
    getSelection: () =>
      readValidated<SelectionSnapshot>(() => host.getSelection(), selectionSchema, "getSelection"),
    getPlayheadFrame: () =>
      readValidated<PlayheadSnapshot>(
        () => host.getPlayheadFrame(),
        playheadSchema,
        "getPlayheadFrame",
      ),
  };
}
