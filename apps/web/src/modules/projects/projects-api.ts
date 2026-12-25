import { z } from "zod";

const projectRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  name: z.string().optional(),
  description: z.string().nullable().optional(),
  updatedAt: z.string().optional(),
  createdAt: z.string().optional(),
  created_at: z.string().optional(),
  crated_at: z.string().optional(),
});

const listSchema = z.object({ projects: z.array(projectRowSchema) });
const singleSchema = z.object({ project: projectRowSchema });

export interface WorkspaceProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly updatedAt: string;
}

export type ApiListResult =
  | { readonly kind: "ok"; readonly projects: readonly WorkspaceProjectSummary[] }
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

function mapSummary(row: z.infer<typeof projectRowSchema>): WorkspaceProjectSummary {
  const title = (row.title ?? row.name ?? "").trim() || row.id;
  const updatedAt = row.updatedAt ?? row.createdAt ?? row.created_at ?? row.crated_at ?? "";
  return {
    id: row.id,
    title,
    description: row.description ?? "",
    updatedAt,
  };
}

export async function listWorkspaceProjects(
  fetchImpl: typeof fetch = fetch,
): Promise<ApiListResult> {
  try {
    const res = await fetchImpl("/api/projects", { method: "GET", credentials: "same-origin" });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    const parsed = listSchema.safeParse(await res.json());
    if (!parsed.success) return { kind: "error", message: "Invalid projects response." };
    return { kind: "ok", projects: parsed.data.projects.map(mapSummary) };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}

export async function createWorkspaceProject(
  input: { readonly title: string; readonly description: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ApiMutateResult> {
  try {
    const res = await fetchImpl("/api/projects", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: input.title,
        name: input.title,
        description: input.description,
      }),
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
  input: { readonly title: string; readonly description: string },
  fetchImpl: typeof fetch = fetch,
): Promise<ApiMutateResult> {
  try {
    const res = await fetchImpl(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: input.title,
        name: input.title,
        description: input.description,
      }),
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
    });
    if (res.status === 401) return { kind: "unauthenticated" };
    if (!res.ok) return { kind: "error", message: `HTTP ${res.status}` };
    return { kind: "ok" };
  } catch (err) {
    return { kind: "error", message: err instanceof Error ? err.message : "Network error." };
  }
}
