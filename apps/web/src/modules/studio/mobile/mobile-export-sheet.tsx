"use client";

import { useState } from "react";
import { Button } from "../../../components/ui/button";
import { Sheet } from "../../../components/ui/dialog";
import { Field, Input, Select } from "../../../components/ui/field";
import { Notice } from "../../../components/ui/notice";
import { EXPORT_PRESETS, type ExportPresetId } from "../../../studio-runtime/export/export-presets";
import type { StudioProjectDocument } from "../../../studio-runtime/projects/project-migrations";
import { downloadProjectJson } from "../chrome/studio-shell-utils";
import type { MobileStudioCopy } from "./mobile-copy";

export interface MobileExportSheetProps {
  readonly open: boolean;
  readonly copy: MobileStudioCopy;
  readonly project: StudioProjectDocument;
  readonly onClose: () => void;
}

export function MobileExportSheet(p: MobileExportSheetProps) {
  const [presetId, setPresetId] = useState<ExportPresetId>("1080p30");
  const [normEnabled, setNormEnabled] = useState(true);
  const [targetLufs, setTargetLufs] = useState("-14");
  const parsed = Number(targetLufs);
  const invalid = normEnabled && (!Number.isFinite(parsed) || parsed < -30 || parsed > -5);

  return (
    <Sheet
      side="bottom"
      open={p.open}
      onOpenChange={(next) => {
        if (!next) p.onClose();
      }}
      title={p.copy.exportCta}
      closeLabel={p.copy.close}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={() => downloadProjectJson(p.project)}>
            {p.copy.downloadJson}
          </Button>
          <Button type="button" variant="primary" disabled>
            {p.copy.exportUnavailable}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3" data-testid="mobile-export-sheet">
        <Notice tone="warning">{p.copy.exportUnavailableNote}</Notice>
        <Field label={p.copy.exportPreset}>
          <Select value={presetId} onChange={(e) => setPresetId(e.target.value as ExportPresetId)}>
            {EXPORT_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {`${preset.label} — ${preset.description}`}
              </option>
            ))}
          </Select>
        </Field>
        <label className="flex min-h-11 items-center gap-2 text-small font-semibold text-ink">
          <input
            type="checkbox"
            checked={normEnabled}
            onChange={(e) => setNormEnabled(e.target.checked)}
          />
          <span>{p.copy.exportNormToggle}</span>
        </label>
        {normEnabled ? (
          <Field label={p.copy.exportNormTarget}>
            <Input
              type="number"
              min={-30}
              max={-5}
              step={0.5}
              value={targetLufs}
              onChange={(e) => setTargetLufs(e.target.value)}
            />
          </Field>
        ) : null}
        {invalid ? <Notice tone="error">{p.copy.exportInvalidLufs}</Notice> : null}
      </div>
    </Sheet>
  );
}
