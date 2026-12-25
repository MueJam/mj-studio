"use client";

import {
  THUMBNAIL_PRESETS,
  THUMBNAIL_TYPOGRAPHY_PAIRINGS,
  type ThumbnailPresetId,
} from "@muejam/sdk";
import { useRef, useState } from "react";
import { Badge } from "../../../components/ui/badge";
import { Button } from "../../../components/ui/button";
import { Field, Input, Select } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import styles from "../../../styles/studio/studio-panels.module.css";
import { useStudioCopy } from "../chrome/copy";
import type { StudioExtraPanelProps } from "./extra-panel-shell";

export default function ThumbnailStudioPanel({
  projectTitle,
  onAnnounce,
  onClose,
}: StudioExtraPanelProps) {
  const copy = useStudioCopy();
  const [presetId, setPresetId] = useState<ThumbnailPresetId>(
    THUMBNAIL_PRESETS[0]?.id ?? "youtube-landscape",
  );
  const [pairingId, setPairingId] = useState<string>(
    THUMBNAIL_TYPOGRAPHY_PAIRINGS[0]?.id ?? "cairo-jakarta",
  );
  const [headline, setHeadline] = useState(projectTitle);
  const [status, setStatus] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const preset = THUMBNAIL_PRESETS.find((e) => e.id === presetId) ?? THUMBNAIL_PRESETS[0];
  const pairing =
    THUMBNAIL_TYPOGRAPHY_PAIRINGS.find((e) => e.id === pairingId) ??
    THUMBNAIL_TYPOGRAPHY_PAIRINGS[0];

  function handleExport(mimeType: "image/png" | "image/webp"): void {
    const canvas = canvasRef.current;
    if (canvas === null || preset === undefined || pairing === undefined) return;
    canvas.width = preset.widthPx;
    canvas.height = preset.heightPx;
    const ctx = canvas.getContext("2d");
    if (ctx === null) {
      setStatus(copy.panels.thumbFailed);
      return;
    }
    const cs = getComputedStyle(document.body);
    ctx.fillStyle = cs.getPropertyValue("--color-stage").trim() || "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = cs.getPropertyValue("--color-on-dark").trim() || "white";
    ctx.font = `${pairing.headingWeight} ${Math.round(canvas.height * 0.11)}px ${pairing.latinHeadingFont}, sans-serif`;
    ctx.fillText(headline.trim() || projectTitle, preset.safeZone.insetLeftPx, canvas.height / 2);

    canvas.toBlob((blob) => {
      if (blob === null) {
        setStatus(copy.panels.thumbFailed);
        return;
      }
      const ext = mimeType === "image/png" ? "png" : "webp";
      const msg = `${preset.widthPx}×${preset.heightPx} ${ext.toUpperCase()} (${Math.round(blob.size / 1024)} KB)`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `thumbnail.${ext}`;
      anchor.click();
      URL.revokeObjectURL(url);
      setStatus(msg);
      onAnnounce(msg);
    }, mimeType);
  }

  return (
    <section
      className={styles.panelCard}
      data-testid="studio-panel-thumbnail"
      aria-label={copy.panels.thumbnail.title}
    >
      <div className={styles.fieldRow}>
        <strong className="text-small font-semibold text-ink">{copy.panels.thumbnail.title}</strong>
        <Badge tone="info">{copy.cloud.localBadge}</Badge>
      </div>
      <Field label={copy.panels.thumbPreset}>
        <Select value={presetId} onChange={(e) => setPresetId(e.target.value as ThumbnailPresetId)}>
          {THUMBNAIL_PRESETS.map((e) => (
            <option key={e.id} value={e.id}>
              {`${e.nameEn} (${e.widthPx}×${e.heightPx})`}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={copy.panels.thumbTypography}>
        <Select value={pairingId} onChange={(e) => setPairingId(e.target.value)}>
          {THUMBNAIL_TYPOGRAPHY_PAIRINGS.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nameEn}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={copy.panels.thumbHeadline}>
        <Input maxLength={80} value={headline} onChange={(e) => setHeadline(e.target.value)} />
      </Field>
      <canvas ref={canvasRef} className="w-full rounded-xs border border-border-subtle" />
      {status !== null ? <Notice tone="success">{status}</Notice> : null}
      <div className={styles.fieldRow}>
        <Button type="button" variant="primary" onClick={() => handleExport("image/png")}>
          {copy.panels.thumbExportPng}
        </Button>
        <Button type="button" variant="secondary" onClick={() => handleExport("image/webp")}>
          {copy.panels.thumbExportWebp}
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          {copy.chrome.close}
        </Button>
      </div>
    </section>
  );
}
