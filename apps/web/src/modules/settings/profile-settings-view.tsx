"use client";

import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Field, Input } from "../../components/ui/field";
import { Notice } from "../../components/ui/notice";
import { Skeleton } from "../../components/ui/skeleton";
import type { Locale } from "../../lib/locale";
import { AvatarUploader } from "./avatar-uploader";
import { fetchCurrentUser, updateDisplayName } from "./settings-api";
import { getSettingsCopy } from "./settings-copy";

function profileErrorNotice(
  unavailable: boolean,
  copy: ReturnType<typeof getSettingsCopy>,
): { readonly tone: "warning" | "error"; readonly text: string } {
  return {
    tone: unavailable ? "warning" : "error",
    text: unavailable ? copy.profileUnavailable : copy.genericError,
  };
}

export function ProfileSettingsView({ locale }: { readonly locale: Locale }) {
  const copy = getSettingsCopy(locale);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [hasAvatar, setHasAvatar] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error" | "warning";
    readonly text: string;
  } | null>(null);

  useEffect(() => {
    void retryTick;
    let active = true;
    setLoading(true);
    setLoadError(false);
    void fetchCurrentUser().then((user) => {
      if (!active) return;
      if (user === null) {
        setLoadError(true);
      } else {
        setEmail(user.email);
        setDisplayName(user.displayName);
        setHasAvatar(user.hasAvatar);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [retryTick]);

  async function handleSave(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    const trimmed = displayName.trim();
    if (trimmed.length === 0 || trimmed.length > 120) {
      setMsg({ tone: "error", text: copy.displayNameInvalid });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await updateDisplayName(trimmed);
    setBusy(false);
    if (!res.ok) {
      setMsg(profileErrorNotice(res.unavailable, copy));
      return;
    }
    setMsg({ tone: "success", text: copy.profileSaved });
  }

  if (loading) return <Skeleton className="h-56 w-full" />;
  if (loadError) {
    return (
      <section className="flex flex-col gap-3" data-testid="profile-settings-error">
        <Notice tone="error">{copy.loadError}</Notice>
        <div>
          <Button type="button" variant="secondary" onClick={() => setRetryTick((n) => n + 1)}>
            {copy.retry}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-5" data-testid="profile-settings-view">
      <header className="flex flex-col gap-1">
        <h1 className="text-h1 font-bold text-ink">{copy.profileTitle}</h1>
        <p className="text-body text-ink-muted">{copy.profileSubtitle}</p>
      </header>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-4"
      >
        <Field label={copy.emailLabel}>
          <Input dir="ltr" value={email} disabled readOnly />
        </Field>
        <Field label={copy.displayNameLabel}>
          <Input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            maxLength={120}
            required
          />
        </Field>
        <Field label={copy.phoneLabel} description={copy.phoneUnavailable}>
          <Input dir="ltr" value="" disabled readOnly placeholder="—" />
        </Field>
        <div>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? copy.saving : copy.saveProfile}
          </Button>
        </div>
        {msg !== null ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
        <AvatarUploader initialHasAvatar={hasAvatar} copy={copy} />
      </form>
    </section>
  );
}
