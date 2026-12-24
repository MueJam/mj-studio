import {
  THUMBNAIL_PRESETS,
  THUMBNAIL_TYPOGRAPHY_PAIRINGS,
  type ThumbnailPresetId,
} from "@muejam/sdk";
import { useRef, useState } from "react";
import type { StudioExtraPanelProps } from "./panel-registry";

export default function ThumbnailStudioPanel(p: StudioExtraPanelProps) {
  const [presetId, setPresetId] = useState<ThumbnailPresetId>(
    THUMBNAIL_PRESETS[0]?.id ?? "youtube-landscape",
  );
  const [pairingId, setPairingId] = useState<string>(
    THUMBNAIL_TYPOGRAPHY_PAIRINGS[0]?.id ?? "cairo-jakarta",
  );
  const [headline, setHeadline] = useState(p.projectTitle);
  const [status, setStatus] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const preset = THUMBNAIL_PRESETS.find((entry) => entry.id === presetId) ?? THUMBNAIL_PRESETS[0];
  const pairing =
    THUMBNAIL_TYPOGRAPHY_PAIRINGS.find((entry) => entry.id === pairingId) ??
    THUMBNAIL_TYPOGRAPHY_PAIRINGS[0];

  const handleExport = (mimeType: "image/png" | "image/webp") => {
    const canvas = canvasRef.current;
    if (canvas === null || preset === undefined || pairing === undefined) return;
    canvas.width = preset.widthPx;
    canvas.height = preset.heightPx;
    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      setStatus("Canvas 2D context unavailable.");
      return;
    }
    ctx.fillStyle = "#16191c";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#f4f7fa";
    ctx.font = `${pairing.headingWeight} ${Math.round(canvas.height * 0.11)}px ${pairing.latinHeadingFont}, sans-serif`;
    ctx.fillText(headline.trim() || p.projectTitle, preset.safeZone.insetLeftPx, canvas.height / 2);

    canvas.toBlob((blob) => {
      if (blob === null) {
        setStatus("Could not encode thumbnail blob.");
        return;
      }
      const ext = mimeType === "image/png" ? "png" : "webp";
      const message = `Exported ${preset.widthPx}×${preset.heightPx} ${ext.toUpperCase()} (${Math.round(blob.size / 1024)} KB) locally.`;
      setStatus(message);
      p.onAnnounce(message);
    }, mimeType);
  };

  return (
    <section
      className="studio-extra-panel"
      data-testid="panel-thumbnail"
      aria-label="Thumbnail Studio"
    >
      <div className="studio-extra-panel__head">
        <h3>Thumbnail Studio</h3>
        <button type="button" className="studio-panel-btn" onClick={p.onClose}>
          Close
        </button>
      </div>
      <div className="studio-panel-card">
        <label className="studio-panel-field">
          <span>Canvas Preset</span>
          <select
            value={presetId}
            onChange={(event) => setPresetId(event.target.value as ThumbnailPresetId)}
          >
            {THUMBNAIL_PRESETS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.nameEn} ({entry.widthPx}×{entry.heightPx})
              </option>
            ))}
          </select>
        </label>
        <label className="studio-panel-field">
          <span>Typography</span>
          <select value={pairingId} onChange={(event) => setPairingId(event.target.value)}>
            {THUMBNAIL_TYPOGRAPHY_PAIRINGS.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label className="studio-panel-field">
          <span>Headline</span>
          <input
            type="text"
            maxLength={80}
            value={headline}
            onChange={(event) => setHeadline(event.target.value)}
          />
        </label>
        <canvas ref={canvasRef} className="studio-thumb-canvas" />
        {status !== null ? <p className="studio-panel-note">{status}</p> : null}
        <div className="studio-panel-row">
          <button
            type="button"
            className="studio-panel-btn studio-panel-btn--primary"
            onClick={() => handleExport("image/png")}
          >
            Export PNG
          </button>
          <button
            type="button"
            className="studio-panel-btn"
            onClick={() => handleExport("image/webp")}
          >
            Export WebP
          </button>
        </div>
      </div>
    </section>
  );
}
