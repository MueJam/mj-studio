import { useState } from "react";
import { hardNavigate } from "../../routes/hard-navigation";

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
