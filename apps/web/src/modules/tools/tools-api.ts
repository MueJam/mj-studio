import type { ToolId } from "@muejam/sdk";
import { z } from "zod";
import { getCloudToolJobKind, isSafePreviewUrl } from "./tool-schemas";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JOB_KINDS = [
  "script_gen",
  "image_gen",
  "sfx_mint",
  "vision_analyze",
  "caption_translate",
] as const;
const JOB_STATUSES = ["queued", "running", "succeeded", "failed"] as const;

const toolJobSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(JOB_KINDS),
  status: z.enum(JOB_STATUSES),
  inputJson: z.record(z.unknown()).default({}),
  outputJson: z.record(z.unknown()).nullable().default(null),
  errorCode: z.string().nullable().default(null),
  estimatedCredits: z.number().finite(),
  actualCredits: z.number().finite().nullable().default(null),
  attachedProjectId: z.string().nullable().default(null),
  createdAtMs: z.number().finite(),
  updatedAtMs: z.number().finite(),
});

const stockItemSchema = z.object({
  id: z.string().min(1),
  provider: z.string().min(1),
  kind: z.enum(["image", "video", "sfx"]),
  previewUrl: z.string().min(1),
  mediaUrl: z.string().min(1),
  widthPx: z.number().finite().optional(),
  heightPx: z.number().finite().optional(),
  durationSec: z.number().finite().optional(),
  tags: z.array(z.string()).default([]),
  author: z.string().default(""),
});

export type ToolJobRecord = z.infer<typeof toolJobSchema>;
export type StockMediaItem = z.infer<typeof stockItemSchema>;

export type ToolApiFailure =
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "unavailable" }
  | { readonly kind: "insufficient_credits" }
  | { readonly kind: "invalid_input" }
  | { readonly kind: "execution_failed" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "error" };

function mapStatus(status: number): ToolApiFailure {
  if (status === 401) return { kind: "unauthenticated" };
  if (status === 402) return { kind: "insufficient_credits" };
  if (status === 404 || status === 503) return { kind: "unavailable" };
  if (status === 400 || status === 413 || status === 415) return { kind: "invalid_input" };
  if (status === 502) return { kind: "execution_failed" };
  return { kind: "error" };
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === "AbortError";
}

function buildTaggedPayload(
  toolId: ToolId,
  inputJson: Readonly<Record<string, unknown>>,
): { readonly kind: string; readonly inputJson: Record<string, unknown> } | null {
  const kind = getCloudToolJobKind(toolId);
  if (kind === null) return null;
  return { kind, inputJson: { ...inputJson, toolId } };
}

export async function estimateToolJob(
  toolId: ToolId,
  inputJson: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly estimatedCredits: number } | ToolApiFailure> {
  const payload = buildTaggedPayload(toolId, inputJson);
  if (!payload) return { kind: "invalid_input" };
  try {
    const res = await fetchImpl("/api/tools/jobs/estimate", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ estimatedCredits: z.number().finite() }).safeParse(await res.json());
    return parsed.success
      ? { kind: "ok", estimatedCredits: parsed.data.estimatedCredits }
      : { kind: "error" };
  } catch (err) {
    return isAbortError(err) ? { kind: "cancelled" } : { kind: "error" };
  }
}

export async function runToolJob(
  toolId: ToolId,
  inputJson: Readonly<Record<string, unknown>>,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly job: ToolJobRecord } | ToolApiFailure> {
  const payload = buildTaggedPayload(toolId, inputJson);
  if (!payload) return { kind: "invalid_input" };
  try {
    const res = await fetchImpl("/api/tools/jobs/run", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: toolJobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch (err) {
    return isAbortError(err) ? { kind: "cancelled" } : { kind: "error" };
  }
}

export async function listToolJobs(
  limit = 100,
  offset = 0,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ readonly kind: "ok"; readonly jobs: readonly ToolJobRecord[] } | ToolApiFailure> {
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
  const safeOffset = Math.max(0, Math.trunc(offset));
  try {
    const res = await fetchImpl(`/api/tools/jobs?limit=${safeLimit}&offset=${safeOffset}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ jobs: z.array(toolJobSchema) }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", jobs: parsed.data.jobs } : { kind: "error" };
  } catch (err) {
    return isAbortError(err) ? { kind: "cancelled" } : { kind: "error" };
  }
}

export async function attachJobToProject(
  jobId: string,
  projectId: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<{ readonly kind: "ok"; readonly job: ToolJobRecord } | ToolApiFailure> {
  const trimmedProject = projectId.trim();
  if (!UUID_RE.test(trimmedProject)) return { kind: "invalid_input" };
  try {
    const res = await fetchImpl(`/api/tools/jobs/${encodeURIComponent(jobId)}/attach-project`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: trimmedProject }),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ job: toolJobSchema }).safeParse(await res.json());
    return parsed.success ? { kind: "ok", job: parsed.data.job } : { kind: "error" };
  } catch (err) {
    return isAbortError(err) ? { kind: "cancelled" } : { kind: "error" };
  }
}

export async function searchStockMedia(
  params: {
    readonly query: string;
    readonly kind: "image" | "video" | "sfx";
    readonly page?: number;
    readonly perPage?: number;
  },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<{ readonly kind: "ok"; readonly items: readonly StockMediaItem[] } | ToolApiFailure> {
  const q = params.query.trim();
  if (q.length === 0 || q.length > 100 || /(?:[a-z][a-z0-9+.-]*:|)\/\//i.test(q)) {
    return { kind: "invalid_input" };
  }
  const qs = new URLSearchParams({
    q,
    kind: params.kind,
    page: String(params.page ?? 1),
    perPage: String(params.perPage ?? 12),
  });
  try {
    const res = await fetchImpl(`/api/tools/stock-search?${qs.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return mapStatus(res.status);
    const parsed = z.object({ items: z.array(stockItemSchema) }).safeParse(await res.json());
    if (!parsed.success) return { kind: "error" };
    return {
      kind: "ok",
      items: parsed.data.items.filter(
        (item) => isSafePreviewUrl(item.mediaUrl) && isSafePreviewUrl(item.previewUrl),
      ),
    };
  } catch (err) {
    return isAbortError(err) ? { kind: "cancelled" } : { kind: "error" };
  }
}

export function buildOutputFilename(toolId: string, jobId: string): string {
  const safeTool = toolId.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const safeId =
    jobId
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 8) || "output";
  return `muejam-${safeTool || "tool"}-${safeId}.json`;
}

export function createToolOutputBlob(job: ToolJobRecord): Blob {
  return new Blob([JSON.stringify(job.outputJson ?? {}, null, 2)], {
    type: "application/json;charset=utf-8",
  });
}

/** Triggers a deferred-revoke Blob download so Chromium finishes saving before release. */
export function startDeferredJsonDownload(
  toolId: string,
  job: ToolJobRecord,
  revokeTimers: Map<string, ReturnType<typeof setTimeout>>,
): void {
  const url = URL.createObjectURL(createToolOutputBlob(job));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = buildOutputFilename(toolId, job.id);
  anchor.click();
  const timer = setTimeout(() => {
    URL.revokeObjectURL(url);
    revokeTimers.delete(url);
  }, 1_000);
  revokeTimers.set(url, timer);
}

export function clearRevokeTimers(revokeTimers: Map<string, ReturnType<typeof setTimeout>>): void {
  for (const [url, timer] of revokeTimers.entries()) {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
  }
  revokeTimers.clear();
}

export function isValidUuid(raw: string): boolean {
  return UUID_RE.test(raw.trim());
}
