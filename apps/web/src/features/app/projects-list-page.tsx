import {
  createMuejamGraphqlClient,
  LIST_MY_PROJECTS_QUERY,
  listMyProjectsSchema,
  MuejamGraphqlError,
} from "@muejam/graphql";
import { EmptyState, Notice, PageHeader, Spinner } from "@muejam/ui";
import { useEffect, useState } from "react";
import { hardNavigate } from "../../routes/hard-navigation";

interface ProjectSummary {
  readonly id: string;
  readonly title: string;
  readonly width: number;
  readonly height: number;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly updatedAt: string;
}

const hasura = createMuejamGraphqlClient({ endpoint: "/api/graphql" });

async function fetchProjects(): Promise<readonly ProjectSummary[]> {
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

export function ProjectsPage() {
  const [projects, setProjects] = useState<readonly ProjectSummary[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchProjects()
      .then((items) => {
        if (active) {
          setProjects(items);
          setStatus("ready");
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setMessage(err instanceof Error ? err.message : "Could not load projects.");
          setStatus("error");
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleDelete(id: string): Promise<void> {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (res.ok) {
      setProjects((prev) => prev.filter((p) => p.id !== id));
      return;
    }
    setMessage("Could not delete that project. Try again.");
  }

  return (
    <>
      <PageHeader
        eyebrow="Workspace"
        title="Projects"
        description="Create a project, set its frame shape and open it in Studio."
        actions={
          <a href="/projects/new" className="btn btn--primary" data-testid="new-project-link">
            New Project
          </a>
        }
      />
      {message !== null ? <Notice tone="error">{message}</Notice> : null}
      {status === "loading" ? (
        <div className="app-gate" role="status">
          <Spinner label="Loading projects" />
          <p>Loading projects…</p>
        </div>
      ) : null}
      {status === "ready" && projects.length === 0 ? (
        <EmptyState
          title="No projects yet"
          body="Create your first project or jump straight into Studio to import footage."
          action={
            <div className="mjs-app__row">
              <a href="/projects/new" className="btn btn--primary">
                Create project
              </a>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => hardNavigate("/studio")}
              >
                Open Studio
              </button>
            </div>
          }
        />
      ) : null}
      {projects.length > 0 ? (
        <div className="mjs-app__grid">
          {projects.map((project) => (
            <article key={project.id} className="mjs-app__card">
              <h2>{project.title}</h2>
              <p className="mjs-app__muted">
                {project.width}×{project.height} · {Math.round(project.fpsNum / project.fpsDen)} fps
              </p>
              <div className="mjs-app__row">
                <button
                  type="button"
                  className="btn btn--primary btn--sm"
                  onClick={() => hardNavigate(`/studio?project=${encodeURIComponent(project.id)}`)}
                >
                  Open in Studio
                </button>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={() => void handleDelete(project.id)}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </>
  );
}
