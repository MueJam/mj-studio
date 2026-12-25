"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import { validateAccountImageFile } from "../brand-kits/image-upload-guard";
import { uploadProfileAvatar } from "./settings-api";
import type { SettingsCopy } from "./settings-copy";

export interface AvatarUploaderProps {
  readonly initialHasAvatar: boolean;
  readonly copy: SettingsCopy;
}

function avatarFailureText(
  res: { readonly status: number; readonly unavailable: boolean },
  copy: SettingsCopy,
): string {
  if (res.status === 413) return copy.avatarTooLarge;
  return res.unavailable ? copy.profileUnavailable : copy.genericError;
}

export function AvatarUploader({ initialHasAvatar, copy }: AvatarUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [showImg, setShowImg] = useState(initialHasAvatar);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error";
    readonly text: string;
  } | null>(null);

  async function onFileChange(file: File | undefined): Promise<void> {
    if (file === undefined || busy) return;
    const check = validateAccountImageFile(file);
    if (!check.ok) {
      setMsg({
        tone: "error",
        text: check.reason === "too_large" ? copy.avatarTooLarge : copy.avatarInvalidType,
      });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await uploadProfileAvatar(file);
    setBusy(false);
    if (!res.ok) {
      setMsg({ tone: "error", text: avatarFailureText(res, copy) });
      return;
    }
    setRev((r) => r + 1);
    setShowImg(true);
    setMsg({ tone: "success", text: copy.avatarUploaded });
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-small font-semibold text-ink">{copy.avatarLabel}</p>
          <p className="text-label text-ink-muted">{copy.avatarHint}</p>
        </div>
        {showImg ? (
          <img
            src={`/api/profile/avatar?v=${rev}`}
            alt={copy.avatarLabel}
            width={64}
            height={64}
            data-testid="profile-avatar-preview"
            className="size-16 rounded-full border-2 border-border object-cover"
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
            <span>{busy ? copy.uploadingAvatar : copy.uploadAvatar}</span>
          </span>
        </Button>
        <input
          ref={inputRef}
          type="file"
          data-testid="profile-avatar-input"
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
