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

async function fetchProjects(): Promise<readonly ProjectSummary[]> {
  const res = await fetch("/api/projects", { credentials: "same-origin" });
  if (!res.ok) {
    throw new Error(
      res.status === 401 ? "Sign in to view your cloud projects." : "Could not load projects.",
    );
  }
  const data = (await res.json()) as { projects?: ProjectSummary[] };
  return data.projects ?? [];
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

  async function handleDelete(id: string) {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
      credentials: "same-origin",
    });
    if (res.ok) setProjects((prev) => prev.filter((p) => p.id !== id));
    else setMessage("Failed to delete project.");
  }

  return (
    <section>
      <div className="mjs-app__header">
        <div>
          <h1>Projects</h1>
          <p className="mjs-app__muted">Local-first timelines synced to Hasura &amp; Wasabi.</p>
        </div>
        <div className="mjs-app__row">
          <a href="/projects/new" className="btn btn--primary" data-testid="new-project-link">
            New Project
          </a>
        </div>
      </div>
      {message !== null ? (
        <p className="mjs-app__error" role="alert">
          {message}
        </p>
      ) : null}
      {status === "loading" ? <p className="mjs-app__muted">Loading projects…</p> : null}
      {status === "ready" && projects.length === 0 ? (
        <div className="mjs-app__card">
          <p>No cloud projects yet. Create one or jump straight into the local Studio.</p>
          <div className="mjs-app__row">
            <a href="/projects/new" className="btn btn--primary">
              Create Project
            </a>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => hardNavigate("/studio")}
            >
              Open Local Studio
            </button>
          </div>
        </div>
      ) : null}
      <div className="mjs-app__grid">
        {projects.map((p) => (
          <article key={p.id} className="mjs-app__card">
            <h2>{p.title}</h2>
            <p className="mjs-app__muted">
              {p.width}×{p.height} · {Math.round(p.fpsNum / p.fpsDen)} fps
            </p>
            <div className="mjs-app__row">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => hardNavigate(`/studio?project=${encodeURIComponent(p.id)}`)}
              >
                Open in Studio
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void handleDelete(p.id)}
              >
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
