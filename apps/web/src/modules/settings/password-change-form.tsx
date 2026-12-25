"use client";

import { useState } from "react";
import { Button } from "../../components/ui/button";
import { Field, Input } from "../../components/ui/field";
import { Notice } from "../../components/ui/notice";
import { changeAccountPassword } from "./settings-api";
import type { SettingsCopy } from "./settings-copy";

function validatePasswordInputs(
  nextPw: string,
  confirmPw: string,
  copy: SettingsCopy,
): string | null {
  if (nextPw.length < 10) return copy.passwordTooShort;
  if (nextPw !== confirmPw) return copy.passwordMismatch;
  return null;
}

function passwordFailureNotice(
  res: { readonly status: number; readonly unavailable: boolean },
  copy: SettingsCopy,
): { readonly tone: "warning" | "error"; readonly text: string } {
  const text =
    res.status === 400 || res.status === 401 ? copy.passwordInvalidCurrent : copy.genericError;
  return { tone: res.unavailable ? "warning" : "error", text };
}

export function PasswordChangeForm({ copy }: { readonly copy: SettingsCopy }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{
    readonly tone: "success" | "error" | "warning";
    readonly text: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    const err = validatePasswordInputs(newPassword, confirmPassword, copy);
    if (err !== null) {
      setMsg({ tone: "error", text: err });
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await changeAccountPassword(currentPassword, newPassword);
    setBusy(false);
    if (!res.ok) {
      setMsg(passwordFailureNotice(res, copy));
      return;
    }
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setMsg({ tone: "success", text: copy.passwordChanged });
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-4"
      data-testid="password-change-form"
    >
      <h2 className="text-h3 font-semibold text-ink">{copy.passwordTitle}</h2>
      <Field label={copy.currentPasswordLabel}>
        <Input
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          required
        />
      </Field>
      <Field label={copy.newPasswordLabel}>
        <Input
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          required
        />
      </Field>
      <Field label={copy.confirmPasswordLabel}>
        <Input
          type="password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
        />
      </Field>
      <div>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? copy.saving : copy.changePasswordBtn}
        </Button>
      </div>
      {msg !== null ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
    </form>
  );
}
