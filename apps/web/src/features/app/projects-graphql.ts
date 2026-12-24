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
    throw new Error("Could not load projects from Hasura.");
  }
}
