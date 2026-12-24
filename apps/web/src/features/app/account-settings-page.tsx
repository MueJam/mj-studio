import { Field, Notice, PageHeader, TextInput } from "@muejam/ui";
import { type FormEvent, useEffect, useState } from "react";
import { authErrorMessage, changePassword, updateUser, useSession } from "../auth/auth-client";

export function SettingsPage() {
  const { data: session } = useSession();
  const [displayName, setDisplayName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState<"profile" | "password" | null>(null);

  useEffect(() => {
    if (session?.user.name !== undefined) setDisplayName(session.user.name);
  }, [session?.user.name]);

  async function saveProfile(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setStatus(null);
    setBusy("profile");
    try {
      const result = await updateUser({ name: displayName.trim() || "Creator" });
      if (result.error) throw result.error;
      setStatus({ tone: "success", text: "Profile updated." });
    } catch (error) {
      setStatus({ tone: "error", text: authErrorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setStatus(null);
    if (newPassword.length < 10) {
      setStatus({ tone: "error", text: "Use at least 10 characters for your new password." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setStatus({ tone: "error", text: "Those passwords do not match yet." });
      return;
    }
    setBusy("password");
    try {
      const result = await changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) throw result.error;
      setStatus({ tone: "success", text: "Password updated. Other sessions were signed out." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      setStatus({ tone: "error", text: authErrorMessage(error) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Account"
        title="Settings"
        description="Update the name shown in your workspace and manage your password."
      />
      {status !== null ? <Notice tone={status.tone}>{status.text}</Notice> : null}
      <div className="mjs-app__grid">
        <form className="mjs-app__form mjs-app__card" onSubmit={(event) => void saveProfile(event)}>
          <h2>Profile</h2>
          <Field label="Display name" htmlFor="settings-name">
            <TextInput
              id="settings-name"
              name="displayName"
              type="text"
              autoComplete="name"
              maxLength={80}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
            />
          </Field>
          <p className="mjs-app__muted">{session?.user.email ?? ""}</p>
          <div className="mjs-app__row">
            <button className="btn btn--primary" type="submit" disabled={busy !== null}>
              {busy === "profile" ? "Saving…" : "Save profile"}
            </button>
          </div>
        </form>
        <form
          className="mjs-app__form mjs-app__card"
          onSubmit={(event) => void submitPassword(event)}
        >
          <h2>Change password</h2>
          <Field label="Current password" htmlFor="settings-current-password">
            <TextInput
              id="settings-current-password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </Field>
          <Field
            label="New password"
            htmlFor="settings-new-password"
            hint="At least 10 characters."
          >
            <TextInput
              id="settings-new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </Field>
          <Field label="Confirm new password" htmlFor="settings-confirm-password">
            <TextInput
              id="settings-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </Field>
          <div className="mjs-app__row">
            <button className="btn btn--primary" type="submit" disabled={busy !== null}>
              {busy === "password" ? "Updating…" : "Update password"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
