"use client";

import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Dialog } from "../../../components/ui/dialog";
import { Field, Input, Select } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import { EXPORT_PRESETS, type ExportPresetId } from "../../../studio-runtime/export/export-presets";
import { useStudioCopy } from "../chrome/copy";

export interface ExportModalProps {
  readonly open: boolean;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

export default function ExportModal({ open, onClose }: ExportModalProps) {
  const copy = useStudioCopy();
  const [presetId, setPresetId] = useState<ExportPresetId>("1080p30");
  const [normEnabled, setNormEnabled] = useState(true);
  const [targetLufs, setTargetLufs] = useState("-14");
  const parsedLufs = Number(targetLufs);
  const lufsInvalid =
    normEnabled && (!Number.isFinite(parsedLufs) || parsedLufs < -30 || parsedLufs > -5);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={copy.modals.exportTitle}
      description={copy.modals.exportDesc}
      closeLabel={copy.chrome.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {copy.modals.exportCancelBtn}
          </Button>
          <Button type="button" variant="primary" disabled>
            {copy.modals.exportStartBtn}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3" data-testid="export-modal">
        <Notice tone="warning">{copy.modals.exportNote}</Notice>
        <Field label={copy.modals.exportPresetLabel}>
          <Select
            value={presetId}
            onChange={(event) => setPresetId(event.target.value as ExportPresetId)}
          >
            {EXPORT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {`${preset.label} — ${preset.description}`}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex min-h-10 items-center gap-2 text-small font-semibold text-ink">
          <input
            type="checkbox"
            checked={normEnabled}
            onChange={(event) => setNormEnabled(event.target.checked)}
          />
          <span>{copy.modals.exportNormToggle}</span>
        </label>
        {normEnabled ? (
          <Field label={copy.modals.exportNormTargetLabel}>
            <Input
              type="number"
              min={-30}
              max={-5}
              step={0.5}
              value={targetLufs}
              onChange={(event) => setTargetLufs(event.target.value)}
            />
          </Field>
        ) : null}
        {lufsInvalid ? <Notice tone="error">{copy.modals.exportInvalidConfig}</Notice> : null}
      </div>
    </Dialog>
  );
}
