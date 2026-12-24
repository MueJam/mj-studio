import { useEffect, useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

interface VoiceCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly dialect: string;
}

function parseVoiceEntry(entry: unknown): VoiceCatalogEntry | null {
  if (typeof entry !== "object" || entry === null) return null;
  const row = entry as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const name = typeof row.name === "string" ? row.name : "";
  if (id.length === 0 || name.length === 0) return null;
  const dialect = typeof row.dialect === "string" ? row.dialect : "Egyptian";
  return { id, name, dialect };
}

function readVoiceCatalog(payload: unknown): readonly VoiceCatalogEntry[] {
  if (typeof payload !== "object" || payload === null) return [];
  const raw = (payload as Record<string, unknown>).voices;
  if (!Array.isArray(raw)) return [];
  return raw.map(parseVoiceEntry).filter((item): item is VoiceCatalogEntry => item !== null);
}

const DEFAULT_VOICES: readonly VoiceCatalogEntry[] = [
  { id: "eg-cairo-narrator", name: "Cairo Narrator", dialect: "Egyptian Arabic" },
  { id: "eg-alex-host", name: "Alexandria Host", dialect: "Egyptian Arabic" },
];

export default function VoiceStudioPanel(p: StudioExtraPanelProps) {
  const [voices, setVoices] = useState<readonly VoiceCatalogEntry[]>(DEFAULT_VOICES);
  const [selectedId, setSelectedId] = useState(DEFAULT_VOICES[0]?.id ?? "");
  const [scriptText, setScriptText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/voice/egyptian-catalog", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!active) return;
        const parsed = readVoiceCatalog(data);
        if (parsed.length > 0) {
          setVoices(parsed);
          setSelectedId(parsed[0]?.id ?? "");
        }
      })
      .catch(() => {
        if (active) setStatus("Using cached Egyptian voice catalog.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleGenerate = async () => {
    const trimmed = scriptText.trim();
    if (trimmed.length === 0) {
      setStatus("Enter Arabic or English voiceover text.");
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/voice/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voiceId: selectedId, text: trimmed }),
      });
      if (!res.ok) {
        setStatus(`Voice preview failed (HTTP ${res.status}).`);
        return;
      }
      setStatus("Voice preview generated.");
      p.onAnnounce("Voice preview generated.");
    } catch {
      setStatus("Voice service unavailable offline.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="studio-extra-panel" data-testid="panel-voice" aria-label="Voice Studio">
      <div className="studio-extra-panel__head">
        <h3>Voice Studio</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-card">
        <label className="studio-panel-field">
          <span>Egyptian Voice</span>
          <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
            {voices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voice.name} ({voice.dialect})
              </option>
            ))}
          </select>
        </label>
        <label className="studio-panel-field">
          <span>Script</span>
          <textarea
            rows={3}
            maxLength={600}
            placeholder="Write voiceover text…"
            value={scriptText}
            onChange={(event) => setScriptText(event.target.value)}
          />
        </label>
        {status !== null ? <p className="studio-panel-note">{status}</p> : null}
        <button
          type="button"
          className="studio-panel-btn studio-panel-btn--primary"
          disabled={busy}
          onClick={() => void handleGenerate()}
        >
          {busy ? "Generating…" : "Generate TTS Preview"}
        </button>
      </div>
    </section>
  );
}
