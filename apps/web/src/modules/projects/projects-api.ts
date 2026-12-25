import { z } from "zod";

const projectRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  name: z.string().optional(),
  description: z.string().nullable().optional(),
  timelineRev: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  fpsNum: z.number().optional(),
  fpsDen: z.number().optional(),
  colorSpace: z.string().optional(),
  audioSampleRate: z.number().optional(),
  updatedAt: z.string().optional(),
  createdAt: z.string().optional(),
  created_at: z.string().optional(),
  crated_at: z.string().optional(),
});

const usageSchema = z.object({
  availableCredits: z.number().finite(),
  reservedCredits: z.number().finite(),
  freeRunsUsedThisMonth: z.number().finite(),
  freeRunsLimit: z.number().finite(),
  planTier: z.string().min(1),
});

const listSchema = z.object({ projects: z.array(projectRowSchema) });
const singleSchema = z.object({ project: projectRowSchema });

export type ProjectColorSpace = "rec709" | "bt2020_pq" | "bt2020_hlg";
export type ProjectSampleRate = 44100 | 48000 | 88200 | 96000;

export interface WorkspaceProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly updatedAt: string;
  readonly timelineRev?: number;
  readonly width?: number;
  readonly height?: number;
  readonly fpsNum?: number;
  readonly fpsDen?: number;
  readonly colorSpace?: string;
  readonly audioSampleRate?: number;
}

export interface CreateProjectInput {
  readonly title: string;
  readonly description?: string;
  readonly width?: number;
  readonly height?: number;
  readonly fpsNum?: number;
  readonly fpsDen?: number;
  readonly colorSpace?: ProjectColorSpace;
  readonly audioSampleRate?: ProjectSampleRate;
}

export interface UpdateProjectInput {
  readonly title?: string;
  readonly description?: string;
  readonly width?: number;
  readonly height?: number;
}

export interface UsageSummary {
  readonly availableCredits: number;
  readonly reservedCredits: number;
  readonly freeRunsUsedThisMonth: number;
  readonly freeRunsLimit: number;
  readonly planTier: string;
}

export type ApiListResult =
  | { readonly kind: "ok"; readonly projects: readonly WorkspaceProjectSummary[] }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error"; readonly message: string };

export type ApiDetailResult =
  | { readonly kind: "ok"; readonly project: WorkspaceProjectSummary }
  | { readonly kind: "not_found" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error"; readonly message: string };

export type ApiMutateResult =
  | { readonly kind: "ok"; readonly project: WorkspaceProjectSummary }
  | { readonly kind: "limit_reached" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error"; readonly message: string };

export type ApiDeleteResult =
  | { readonly kind: "ok" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error"; readonly message: string };

export type ApiUsageResult =
  | { readonly kind: "ok"; readonly summary: UsageSummary }
  | { readonly kind: "unavailable" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "error" };

function pickOptionalSpecs(row: z.infer<typeof projectRowSchema>) {
  return Object.fromEntries(
    Object.entries({
      timelineRev: row.timelineRev,
      width: row.width,
      height: row.height,
      fpsNum: row.fpsNum,
      fpsDen: row.fpsDen,
      colorSpace: row.colorSpace,
      audioSampleRate: row.audioSampleRate,
    }).filter(([, value]) => value !== undefined),
  );
}

function mapSummary(row: z.infer<typeof projectRowSchema>): WorkspaceProjectSummary {
  const title = (row.title ?? row.name ?? "").trim() || row.id;
  const updatedAt = row.updatedAt ?? row.createdAt ?? row.created_at ?? row.crated_at ?? "";
  return {
    id: row.id,
    title,
    description: row.description ?? "",
    updatedAt,
    ...pickOptionalSpecs(row),
  };
}

/** Builds strict Drizzle-compatible POST payload (accepted by both Drizzle and hasura-prod). */
function buildCreatePayload(input: CreateProjectInput): Record<string, unknown> {
  const payload: Record<string, unknown> = { title: input.title.trim() };
  if (input.width !== undefined) payload.width = input.width;
  if (input.height !== undefined) payload.height = input.height;
  if (input.fpsNum !== undefined) payload.fpsNum = input.fpsNum;
  if (input.fpsDen !== undefined) payload.fpsDen = input.fpsDen;
  if (input.colorSpace !== undefined) payload.colorSpace = input.colorSpace;
  if (input.audioSampleRate !== undefined) payload.audioSampleRate = input.audioSampleRate;
  return payload;
}

/** Builds strict Drizzle-compatible PATCH payload (accepted by both Drizzle and hasura-prod). */
function buildUpdatePayload(input: UpdateProjectInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (input.title !== undefined) payload.title = input.title.trim();
  if (input.width !== undefined) payload.width = input.width;
  if (input.height !== undefined) payload.height = input.height;
  return payload;
}

export async function listWorkspaceProjects(
  fetchImpl: typeof fetch = fetch,
): Promise<ApiListResult> {
  try {
    const res = await fetchImpl("/api/projects", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    const parsed = listSchema.safeParse(await res.json());
    if (!parsed.success) return { kind: "error", message: "Invalid projects response." };
    return { kind: "ok", projects: parsed.data.projects.map(mapSummary) };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function getWorkspaceProject(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiDetailResult> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(id)}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (res.status === 404) return { kind: "not_found" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    const parsed = singleSchema.safeParse(await res.json());
    if (!parsed.success) return { kind: "error", message: "Invalid project response." };
    return { kind: "ok", project: mapSummary(parsed.data.project) };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function createWorkspaceProject(
  input: CreateProjectInput,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiMutateResult> {
  try {
    const res = await fetchImpl("/api/projects", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildCreatePayload(input)),
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (res.status === 403) {
      const body = (await res.json().catch(() => ({}))) as { error?: { code?: string } };
      if (body.error?.code === "PROJECT_LIMIT_REACHED") return { kind: "limit_reached" };
    }
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    const parsed = singleSchema.safeParse(await res.json());
    if (!parsed.success) return { kind: "error", message: "Invalid create response." };
    return { kind: "ok", project: mapSummary(parsed.data.project) };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function updateWorkspaceProject(
  id: string,
  input: UpdateProjectInput,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiMutateResult> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildUpdatePayload(input)),
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    const parsed = singleSchema.safeParse(await res.json());
    if (!parsed.success) return { kind: "error", message: "Invalid update response." };
    return { kind: "ok", project: mapSummary(parsed.data.project) };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function deleteWorkspaceProject(
  id: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ApiDeleteResult> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    return { kind: "ok" };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function getUsageSummary(fetchImpl: typeof fetch = fetch): Promise<ApiUsageResult> {
  try {
    const res = await fetchImpl("/api/usage", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (res.status === 404 || res.status === 503) return { kind: "unavailable" };
    if (!res.ok) return { kind: "error" };
    const parsed = usageSchema.safeParse(await res.json());
    return parsed.success ? { kind: "ok", summary: parsed.data } : { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}
