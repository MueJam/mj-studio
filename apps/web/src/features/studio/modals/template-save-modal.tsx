import { useEffect, useState } from "react";
import { ModalShell } from "./modal-shell";
import { readTemplateList, submitTemplateRequest, type TemplateSummary } from "./template-save-api";

export interface TemplateSaveModalProps {
  readonly projectTitle: string;
  readonly projectId: string;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

export default function TemplateSaveModal(p: TemplateSaveModalProps) {
  const [name, setName] = useState(p.projectTitle);
  const [category, setCategory] = useState("shorts");
  const [mode, setMode] = useState<"create" | "replace">("create");
  const [targetId, setTargetId] = useState("");
  const [templates, setTemplates] = useState<readonly TemplateSummary[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/templates", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!active) return;
        const list = readTemplateList(data);
        setTemplates(list);
        if (list[0] !== undefined) setTargetId(list[0].id);
      })
      .catch(() => {
        if (active) setStatus("Offline preview: template list unavailable.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setStatus("Enter a template name.");
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const message = await submitTemplateRequest({
        isReplace: mode === "replace" && targetId.length > 0,
        targetId,
        name: trimmed,
        category,
        projectId: p.projectId,
      });
      p.onAnnounce(message);
      setStatus(message);
    } catch {
      setStatus("Network unavailable while saving template.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      title="Save as Template"
      description="Create a reusable template or replace an existing one."
      testId="template-save-modal"
      onClose={p.onClose}
    >
      <div className="studio-panel-card">
        <div className="studio-panel-row">
          <button
            type="button"
            className="studio-panel-btn"
            aria-pressed={mode === "create"}
            onClick={() => setMode("create")}
          >
            New template
          </button>
          <button
            type="button"
            className="studio-panel-btn"
            aria-pressed={mode === "replace"}
            onClick={() => setMode("replace")}
          >
            Replace existing
          </button>
        </div>
        <label className="studio-panel-field">
          <span>Template name</span>
          <input
            type="text"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="studio-panel-field">
          <span>Category</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="shorts">Shorts</option>
            <option value="education">Education</option>
            <option value="podcast">Podcast</option>
            <option value="marketing">Marketing</option>
          </select>
        </label>
        {mode === "replace" && templates.length > 0 ? (
          <label className="studio-panel-field">
            <span>Target template</span>
            <select value={targetId} onChange={(event) => setTargetId(event.target.value)}>
              {templates.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {status !== null ? <p className="studio-panel-note">{status}</p> : null}
        <div className="studio-panel-row">
          <button
            type="button"
            className="studio-panel-btn studio-panel-btn--primary"
            disabled={saving}
            onClick={() => void handleSubmit()}
          >
            {saving ? "Saving…" : mode === "replace" ? "Replace template" : "Save template"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
