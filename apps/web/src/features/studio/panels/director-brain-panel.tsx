import { useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

type DirectorTabId = "director" | "brain" | "audit" | "review";

const TAB_ENDPOINTS: Readonly<Record<DirectorTabId, { label: string; endpoint: string }>> = {
  director: { label: "Director", endpoint: "/api/ai/director/plan" },
  brain: { label: "Brain", endpoint: "/api/ai/creative-brain/analyze" },
  audit: { label: "Audit", endpoint: "/api/ai/content-audit" },
  review: { label: "Review", endpoint: "/api/ai/editing/post-render-review" },
};

const TAB_IDS: readonly DirectorTabId[] = ["director", "brain", "audit", "review"];

export default function DirectorBrainPanel(p: StudioExtraPanelProps) {
  const [activeTab, setActiveTab] = useState<DirectorTabId>("director");
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRun = async () => {
    const config = TAB_ENDPOINTS[activeTab];
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(config.endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectTitle: p.projectTitle,
          prompt: prompt.trim(),
        }),
      });
      if (!res.ok) {
        setStatus(`${config.label} request failed (HTTP ${res.status}).`);
        return;
      }
      const message = `${config.label} analysis ready.`;
      setStatus(message);
      p.onAnnounce(message);
    } catch {
      setStatus(`${config.label} service unavailable offline.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="studio-extra-panel"
      data-testid="panel-director"
      aria-label="Director and Creative Brain"
    >
      <div className="studio-extra-panel__head">
        <h3>Director &amp; Brain</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-row" role="tablist" aria-label="Director tools">
        {TAB_IDS.map((tabId) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            aria-selected={activeTab === tabId}
            className="studio-panel-btn"
            onClick={() => {
              setActiveTab(tabId);
              setStatus(null);
            }}
          >
            {TAB_ENDPOINTS[tabId].label}
          </button>
        ))}
      </div>
      <div className="studio-panel-card">
        <label className="studio-panel-field">
          <span>Goal ({TAB_ENDPOINTS[activeTab].label})</span>
          <textarea
            rows={2}
            maxLength={400}
            placeholder="Describe pacing, hook, or review criteria…"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        {status !== null ? <p className="studio-panel-note">{status}</p> : null}
        <button
          type="button"
          className="studio-panel-btn studio-panel-btn--primary"
          disabled={busy}
          onClick={() => void handleRun()}
        >
          {busy ? "Running…" : `Run ${TAB_ENDPOINTS[activeTab].label}`}
        </button>
      </div>
    </section>
  );
}
