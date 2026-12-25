"use client";

import { Clapperboard, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { Notice } from "../../components/ui/notice";
import type { Locale } from "../../lib/locale";
import { BrandKitFields } from "./brand-kit-fields";
import { BrandKitLogoUploader } from "./brand-kit-logo-uploader";
import { BrandKitSwatchCanvas } from "./brand-kit-swatch-canvas";
import { type BrandKitRecord, deleteBrandKit, updateBrandKit } from "./brand-kits-api";
import type { BrandKitsCopy } from "./brand-kits-copy";
import { isValidHexColor } from "./palette-presets";
import { useBrandKitDraft } from "./use-brand-kit-draft";

export interface BrandKitEditorProps {
  readonly locale: Locale;
  readonly kit: BrandKitRecord;
  readonly copy: BrandKitsCopy;
  readonly onUpdated: (next: BrandKitRecord) => void;
  readonly onDeleted: (id: string) => void;
}

function validateDraft(
  name: string,
  primary: string,
  accent: string,
  bg: string,
  copy: BrandKitsCopy,
): string | null {
  const len = name.trim().length;
  if (len === 0 || len > 120) return copy.invalidName;
  if (!isValidHexColor(primary) || !isValidHexColor(accent) || !isValidHexColor(bg)) {
    return copy.invalidHex;
  }
  return null;
}

export function BrandKitEditor({ locale, kit, copy, onUpdated, onDeleted }: BrandKitEditorProps) {
  const d = useBrandKitDraft(kit);
  const [busy, setBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error";
    readonly text: string;
  } | null>(null);

  async function handleSave(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    const err = validateDraft(d.name, d.primary, d.accent, d.bg, copy);
    if (err !== null) {
      setMsg({ tone: "error", text: err });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await updateBrandKit(kit.id, {
      name: d.name.trim(),
      fontsJson: { primary: d.font },
      paletteJson: { primary: d.primary, accent: d.accent, background: d.bg },
      captionPresetJson: { style: d.caption },
    });
    setBusy(false);
    if (!res.ok) {
      setMsg({ tone: "error", text: res.unavailable ? copy.unavailableBody : copy.saveError });
      return;
    }
    onUpdated(res.data);
    setMsg({ tone: "success", text: copy.saved });
  }

  async function handleDelete(): Promise<void> {
    setBusy(true);
    const res = await deleteBrandKit(kit.id);
    setBusy(false);
    setDeleteOpen(false);
    if (res.ok) onDeleted(kit.id);
    else setMsg({ tone: "error", text: res.unavailable ? copy.unavailableBody : copy.saveError });
  }

  return (
    <form
      onSubmit={(e) => void handleSave(e)}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <BrandKitSwatchCanvas primary={d.primary} accent={d.accent} background={d.bg} />
        <a
          href={`/${locale}/studio?brandKitId=${encodeURIComponent(kit.id)}`}
          data-testid="apply-brand-kit-studio"
          className="mj-focus-ring inline-flex min-h-11 items-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris hover:bg-iris-pressed"
        >
          <Clapperboard aria-hidden="true" className="size-4" />
          <span>{copy.applyToStudio}</span>
        </a>
      </div>
      <BrandKitFields draft={d} copy={copy} />
      <BrandKitLogoUploader
        kitId={kit.id}
        hasLogo={kit.hasLogo}
        copy={copy}
        onUploaded={() => onUpdated({ ...kit, hasLogo: true })}
      />
      {msg !== null ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        <Button type="button" variant="danger" disabled={busy} onClick={() => setDeleteOpen(true)}>
          <span className="inline-flex items-center gap-1.5">
            <Trash2 aria-hidden="true" className="size-4" />
            <span>{copy.deleteKit}</span>
          </span>
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? copy.saving : copy.saveKit}
        </Button>
      </div>
      <Dialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={copy.confirmDeleteTitle}
        description={copy.confirmDeleteBody}
        closeLabel={copy.cancel}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setDeleteOpen(false)}>
              {copy.cancel}
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={busy}
              onClick={() => void handleDelete()}
            >
              {copy.deleteKit}
            </Button>
          </>
        }
      />
    </form>
  );
}
