"use client";

import { Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { uploadBrandKitLogo } from "./brand-kits-api";
import type { BrandKitsCopy } from "./brand-kits-copy";
import { validateAccountImageFile } from "./image-upload-guard";

export interface BrandKitLogoUploaderProps {
  readonly kitId: string;
  readonly hasLogo: boolean;
  readonly copy: BrandKitsCopy;
  readonly onUploaded: () => void;
}

function logoErrorText(reason: string, copy: BrandKitsCopy): string {
  return reason === "too_large" ? copy.logoTooLarge : copy.logoInvalidType;
}

function logoFailureText(
  res: { readonly status: number; readonly unavailable: boolean },
  copy: BrandKitsCopy,
): string {
  if (res.status === 413) return copy.logoTooLarge;
  return res.unavailable ? copy.unavailableBody : copy.saveError;
}

export function BrandKitLogoUploader({
  kitId,
  hasLogo,
  copy,
  onUploaded,
}: BrandKitLogoUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [showImg, setShowImg] = useState(hasLogo);
  useEffect(() => {
    setShowImg(hasLogo);
  }, [hasLogo]);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error";
    readonly text: string;
  } | null>(null);

  async function onFileChange(file: File | undefined): Promise<void> {
    if (file === undefined || busy) return;
    const check = validateAccountImageFile(file);
    if (!check.ok) {
      setMsg({ tone: "error", text: logoErrorText(check.reason, copy) });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await uploadBrandKitLogo(kitId, file);
    setBusy(false);
    if (!res.ok) {
      setMsg({ tone: "error", text: logoFailureText(res, copy) });
      return;
    }
    setRev((r) => r + 1);
    setShowImg(true);
    setMsg({ tone: "success", text: copy.logoUploaded });
    onUploaded();
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-small font-semibold text-ink">{copy.logoLabel}</p>
          <p className="text-label text-ink-muted">{copy.logoHint}</p>
        </div>
        {showImg ? (
          <img
            src={`/api/brand-kits/${encodeURIComponent(kitId)}/logo?v=${rev}`}
            alt={copy.logoLabel}
            width={64}
            height={64}
            className="size-16 border-2 border-border bg-paper object-contain p-1"
          />
        ) : null}
      </div>
      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          <span className="inline-flex items-center gap-2">
            <Upload aria-hidden="true" className="size-4" />
            <span>{busy ? copy.uploadingLogo : copy.uploadLogo}</span>
          </span>
        </Button>
        <input
          ref={inputRef}
          type="file"
          data-testid="brand-kit-logo-input"
          accept="image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void onFileChange(file);
          }}
        />
      </div>
      {msg !== null ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
    </div>
  );
}
