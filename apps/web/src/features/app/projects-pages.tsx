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

const PRESETS = [
  { id: "16:9", label: "Landscape 16:9 (1920×1080)", width: 1920, height: 1080 },
  { id: "9:16", label: "Vertical 9:16 (1080×1920)", width: 1080, height: 1920 },
  { id: "1:1", label: "Square 1:1 (1080×1080)", width: 1080, height: 1080 },
  { id: "4:5", label: "Portrait 4:5 (1080×1350)", width: 1080, height: 1350 },
] as const;

export function NewProjectPage() {
  const [title, setTitle] = useState("");
  const [presetId, setPresetId] = useState<string>("16:9");
  const [fpsNum, setFpsNum] = useState(30);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || "Untitled Project",
          width: preset.width,
          height: preset.height,
          fpsNum,
          fpsDen: 1,
        }),
      });
      if (!res.ok) throw new Error("Sign in and try again to create a cloud project.");
      const data = (await res.json()) as { project: { id: string } };
      hardNavigate(`/studio?project=${encodeURIComponent(data.project.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
      setSubmitting(false);
    }
  }

  return (
    <section>
      <div className="mjs-app__header">
        <h1>New Project</h1>
        <a href="/projects" className="btn btn--secondary">
          Back to Projects
        </a>
      </div>
      {error !== null ? (
        <p className="mjs-app__error" role="alert">
          {error}
        </p>
      ) : null}
      <form className="mjs-app__form mjs-app__card" onSubmit={(e) => void handleSubmit(e)}>
        <label className="mjs-app__field">
          <span>Project Title</span>
          <input
            type="text"
            required
            maxLength={160}
            value={title}
            placeholder="Episode 12 — Cairo Launch"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="mjs-app__field">
          <span>Aspect Ratio</span>
          <select value={presetId} onChange={(e) => setPresetId(e.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="mjs-app__field">
          <span>Frame Rate</span>
          <select value={fpsNum} onChange={(e) => setFpsNum(Number(e.target.value))}>
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps</option>
          </select>
        </label>
        <button type="submit" className="btn btn--primary" disabled={submitting}>
          {submitting ? "Creating…" : "Create & Open Studio"}
        </button>
      </form>
    </section>
  );
}
