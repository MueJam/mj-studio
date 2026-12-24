import type { Context, Hono } from "hono";
import { z } from "zod";
import { utf8Decode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import { getValidatedBodyBytes, isJsonContentType } from "../middleware/json-body-limit";
import { getOwnerId } from "../middleware/ownership";
import type { EdgeEnv } from "../middleware/types";
import type { IProjectsRepository } from "./projects";

export const FLICKS_PER_SECOND = 705_600_000;
export const MAX_SAFE_FLICKS = Number.MAX_SAFE_INTEGER;

const renderRequestSchema = z
  .object({
    projectId: z.string().uuid(),
    widthPx: z.number().int().min(16).max(8_192),
    heightPx: z.number().int().min(16).max(8_192),
    fpsNum: z.number().int().min(1).max(240_000),
    fpsDen: z.number().int().min(1).max(10_000).default(1),
    durationFlicks: z.number().int().positive().max(MAX_SAFE_FLICKS),
    startFlicks: z.number().int().nonnegative().max(MAX_SAFE_FLICKS).optional(),
    endFlicks: z.number().int().positive().max(MAX_SAFE_FLICKS).optional(),
    container: z.enum(["mp4", "webm"]).default("mp4"),
    videoCodec: z.enum(["avc1", "hev1", "vp09", "av01"]).default("avc1"),
    audioCodec: z.enum(["mp4a.40.2", "opus", "flac"]).default("mp4a.40.2"),
    videoBitrateBps: z.number().int().min(100_000).max(200_000_000).default(8_000_000),
    audioBitrateBps: z.number().int().min(32_000).max(512_000).default(192_000),
    colorSpace: z.enum(["rec709", "bt2020_pq", "bt2020_hlg"]).default("rec709"),
    compositionId: z.string().trim().min(1).max(128).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    const start = val.startFlicks ?? 0;
    const end = val.endFlicks ?? val.durationFlicks;
    if (end <= start) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "endFlicks must be greater than startFlicks.",
        path: ["endFlicks"],
      });
    }
    if (end > val.durationFlicks) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "endFlicks cannot exceed durationFlicks.",
        path: ["endFlicks"],
      });
    }
  });

export type ValidatedRenderRequest = z.infer<typeof renderRequestSchema>;

export interface ClientWebCodecsExportPlan {
  readonly mode: "client_webcodecs";
  readonly target: "T-018";
  readonly route: "render" | "remotion";
  readonly projectId: string;
  readonly compositionId: string | null;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly startFlicks: number;
  readonly endFlicks: number;
  readonly durationFlicks: number;
  readonly container: "mp4" | "webm";
  readonly videoCodec: "avc1" | "hev1" | "vp09" | "av01";
  readonly audioCodec: "mp4a.40.2" | "opus" | "flac";
  readonly videoBitrateBps: number;
  readonly audioBitrateBps: number;
  readonly colorSpace: "rec709" | "bt2020_pq" | "bt2020_hlg";
  readonly estimatedFrameCount: number;
  readonly createdAtMs: number;
}

export interface RenderWorkerDispatchResult {
  readonly jobId: string;
  readonly status: "queued" | "accepted";
}

export interface IRenderWorkerPort {
  dispatchRender(params: {
    readonly ownerId: string;
    readonly plan: ClientWebCodecsExportPlan;
  }): Promise<RenderWorkerDispatchResult>;
}

export interface RenderRouteDeps {
  readonly projectsRepo: Pick<IProjectsRepository, "findByIdForOwner">;
  readonly renderWorker?: IRenderWorkerPort;
  readonly nowFn?: () => number;
}

function buildExportPlan(
  route: "render" | "remotion",
  input: ValidatedRenderRequest,
  nowMs: number,
): ClientWebCodecsExportPlan {
  const startFlicks = input.startFlicks ?? 0;
  const endFlicks = input.endFlicks ?? input.durationFlicks;
  const rangeFlicks = endFlicks - startFlicks;
  const fps = input.fpsNum / input.fpsDen;
  const estimatedFrameCount = Math.max(1, Math.ceil((rangeFlicks / FLICKS_PER_SECOND) * fps));
  return {
    mode: "client_webcodecs",
    target: "T-018",
    route,
    projectId: input.projectId,
    compositionId: input.compositionId ?? null,
    widthPx: input.widthPx,
    heightPx: input.heightPx,
    fpsNum: input.fpsNum,
    fpsDen: input.fpsDen,
    startFlicks,
    endFlicks,
    durationFlicks: input.durationFlicks,
    container: input.container,
    videoCodec: input.videoCodec,
    audioCodec: input.audioCodec,
    videoBitrateBps: input.videoBitrateBps,
    audioBitrateBps: input.audioBitrateBps,
    colorSpace: input.colorSpace,
    estimatedFrameCount,
    createdAtMs: nowMs,
  };
}

async function handleRenderRequest(
  c: Context<EdgeEnv>,
  deps: RenderRouteDeps,
  route: "render" | "remotion",
): Promise<Response> {
  const ownerId = getOwnerId(c);
  if (!isJsonContentType(c.req.header("content-type"))) {
    return jsonError(415, "unsupported_media_type", "Expected application/json body.");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(utf8Decode(getValidatedBodyBytes(c)));
  } catch {
    return jsonError(400, "invalid_json", "Request body is not valid JSON.");
  }
  const parsed = renderRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(400, "invalid_request", "Render request payload is invalid.");
  }
  const project = await deps.projectsRepo.findByIdForOwner(ownerId, parsed.data.projectId);
  if (project === null) {
    return jsonError(404, "not_found", "Project not found.");
  }
  const plan = buildExportPlan(route, parsed.data, (deps.nowFn ?? Date.now)());
  if (deps.renderWorker !== undefined) {
    const dispatched = await deps.renderWorker.dispatchRender({ ownerId, plan });
    return jsonResponse(202, { mode: "worker_dispatched", job: dispatched, plan });
  }
  return jsonResponse(200, { plan });
}

/**
 * Registers declarative `POST /api/render` and `POST /api/remotion/render` endpoints.
 * Produces validated client `T-018` WebCodecs export plans or dispatches to an injected
 * `IRenderWorkerPort` — zero server `ffmpeg-static`, child processes, or disk writes.
 */
export function registerRenderRoutes(app: Hono<EdgeEnv>, deps: RenderRouteDeps): void {
  app.post("/api/render", (c) => handleRenderRequest(c, deps, "render"));
  app.post("/api/remotion/render", (c) => handleRenderRequest(c, deps, "remotion"));
}
