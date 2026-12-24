import { useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

interface GenerationTask {
  readonly id: string;
  readonly prompt: string;
  readonly state: "queued" | "completed" | "failed";
}

export default function AiGenerationPanel(p: StudioExtraPanelProps) {
  const [prompt, setPrompt] = useState("");
  const [tasks, setTasks] = useState<readonly GenerationTask[]>([]);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async () => {
    const trimmed = prompt.trim();
    if (trimmed.length === 0) return;
    const taskId = `gen-${Date.now()}`;
    const nextTask: GenerationTask = { id: taskId, prompt: trimmed, state: "queued" };
    setTasks((prev) => [nextTask, ...prev].slice(0, 6));
    setPrompt("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai/code-mode/plan", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: trimmed, projectTitle: p.projectTitle }),
      });
      const nextState: GenerationTask["state"] = res.ok ? "completed" : "failed";
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, state: nextState } : t)));
      p.onAnnounce(res.ok ? "Generation task completed." : "Generation task failed.");
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, state: "failed" } : t)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="studio-extra-panel"
      data-testid="panel-ai-gen"
      aria-label="AI Generation Center"
    >
      <div className="studio-extra-panel__head">
        <h3>AI Generation Center</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-card">
        <label className="studio-panel-field">
          <span>Prompt</span>
          <input
            type="text"
            maxLength={240}
            placeholder="Generate B-roll or motion scene…"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="studio-panel-btn studio-panel-btn--primary"
          disabled={busy || prompt.trim().length === 0}
          onClick={() => void handleSubmit()}
        >
          {busy ? "Queueing…" : "Queue Task"}
        </button>
        <div className="studio-panel-note" data-testid="persistent-task-indicator" role="status">
          Active tasks: {tasks.filter((t) => t.state === "queued").length} / Total: {tasks.length}
        </div>
        {tasks.length > 0 ? (
          <ul className="studio-panel-list">
            {tasks.map((task) => (
              <li key={task.id} className="studio-panel-list__item">
                <span>{task.prompt}</span>
                <span className="studio-panel-badge">{task.state}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
