import { Field, Notice, PageHeader, Select, TextInput } from "@muejam/ui";
import { type FormEvent, useState } from "react";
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    const preset = PRESETS.find((item) => item.id === presetId) ?? PRESETS[0];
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
      if (!res.ok) throw new Error("Could not create the project. Sign in and try again.");
      const data = (await res.json()) as { project: { id: string } };
      hardNavigate(`/studio?project=${encodeURIComponent(data.project.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the project.");
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Projects"
        title="New project"
        description="Name the project and choose its frame shape and frame rate."
        actions={
          <a href="/projects" className="btn btn--secondary">
            Back to Projects
          </a>
        }
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      <form className="mjs-app__form mjs-app__card" onSubmit={(event) => void handleSubmit(event)}>
        <Field label="Project title" htmlFor="project-title">
          <TextInput
            id="project-title"
            name="title"
            type="text"
            required
            maxLength={160}
            autoComplete="off"
            value={title}
            placeholder="Episode 12 — Cairo Launch"
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <Field label="Aspect ratio" htmlFor="project-aspect">
          <Select
            id="project-aspect"
            name="aspect"
            value={presetId}
            onChange={(event) => setPresetId(event.target.value)}
          >
            {PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Frame rate" htmlFor="project-fps">
          <Select
            id="project-fps"
            name="fps"
            value={fpsNum}
            onChange={(event) => setFpsNum(Number(event.target.value))}
          >
            <option value={24}>24 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps</option>
          </Select>
        </Field>
        <div className="mjs-app__row">
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? "Creating…" : "Create & Open Studio"}
          </button>
        </div>
      </form>
    </>
  );
}
