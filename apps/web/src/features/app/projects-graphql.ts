import {
  createMuejamGraphqlClient,
  LIST_MY_PROJECTS_QUERY,
  listMyProjectsSchema,
  MuejamGraphqlError,
} from "@muejam/graphql";

export interface ProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly updatedAt: string;
}

const hasura = createMuejamGraphqlClient({ endpoint: "/api/graphql" });

function toProjectSummary(item: unknown): ProjectSummary | null {
  if (item === null || typeof item !== "object") return null;
  const row = item as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.title !== "string") return null;
  return {
    id: row.id,
    title: row.title,
    width: typeof row.width === "number" ? row.width : 1920,
    height: typeof row.height === "number" ? row.height : 1080,
    fpsNum: typeof row.fpsNum === "number" ? row.fpsNum : 30,
    fpsDen: typeof row.fpsDen === "number" ? row.fpsDen : 1,
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
  };
}

function parseRestProjects(payload: unknown): readonly ProjectSummary[] {
  if (payload === null || typeof payload !== "object") return [];
  const rawList = (payload as { projects?: unknown }).projects;
  if (!Array.isArray(rawList)) return [];
  const out: ProjectSummary[] = [];
  for (const item of rawList) {
    const parsed = toProjectSummary(item);
    if (parsed !== null) out.push(parsed);
  }
  return out;
}

async function fetchProjectsFromRest(): Promise<readonly ProjectSummary[]> {
  const res = await fetch("/api/projects", {
    method: "GET",
    credentials: "same-origin",
  });
  if (res.status === 401) {
    throw new Error("Sign in to view your projects.");
  }
  if (!res.ok) {
    throw new Error("Could not load projects.");
  }
  return parseRestProjects(await res.json());
}

export async function fetchProjects(): Promise<readonly ProjectSummary[]> {
  try {
    const data = await hasura.execute({
      operationName: "ListMyProjects",
      query: LIST_MY_PROJECTS_QUERY,
      schema: listMyProjectsSchema,
    });
    return data.projects.map((row) => ({
      id: row.id,
      title: row.title,
      width: row.width,
      height: row.height,
      fpsNum: row.fps_num,
      fpsDen: row.fps_den,
      updatedAt: row.updated_at,
    }));
  } catch (error) {
    if (error instanceof MuejamGraphqlError && error.status === 401) {
      throw new Error("Sign in to view your projects.");
    }
    return fetchProjectsFromRest();
  }
}
