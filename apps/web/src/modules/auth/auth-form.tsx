"use client";

import { useState } from "react";
import { Button, Field, Input, Notice } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { type AuthCopy, getAuthCopy, resolveSafeNextPath } from "./auth-copy";

export interface AuthFormProps {
  readonly locale: Locale;
  readonly nextPath?: string;
}

type AuthMode = "sign-in" | "sign-up";

async function submitAuthRequest(
  mode: AuthMode,
  payload: { readonly name: string; readonly email: string; readonly password: string },
  copy: AuthCopy,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
  const endpoint = mode === "sign-in" ? "/api/auth/sign-in/email" : "/api/register";
  const body =
    mode === "sign-in"
      ? { email: payload.email, password: payload.password, rememberMe: true }
      : { email: payload.email, password: payload.password, name: payload.name || undefined };
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true };
    if (res.status === 401) return { ok: false, message: copy.invalidCredentials };
    if (res.status === 409) return { ok: false, message: copy.emailExists };
    return { ok: false, message: mode === "sign-in" ? copy.invalidCredentials : copy.networkError };
  } catch {
    return { ok: false, message: copy.networkError };
  }
}

function AuthModeTabs({
  mode,
  copy,
  onSelect,
}: {
  readonly mode: AuthMode;
  readonly copy: AuthCopy;
  readonly onSelect: (next: AuthMode) => void;
}) {
  const cls = (active: boolean) =>
    `min-h-11 px-4 text-small font-semibold ${active ? "bg-iris text-on-iris" : "text-ink hover:bg-paper"}`;
  return (
    <div className="grid grid-cols-2 border-2 border-border bg-paper-deep">
      <button
        type="button"
        data-testid="auth-tab-sign-in"
        aria-pressed={mode === "sign-in"}
        className={cls(mode === "sign-in")}
        onClick={() => onSelect("sign-in")}
      >
        {copy.signInTab}
      </button>
      <button
        type="button"
        data-testid="auth-tab-sign-up"
        aria-pressed={mode === "sign-up"}
        className={cls(mode === "sign-up")}
        onClick={() => onSelect("sign-up")}
      >
        {copy.signUpTab}
      </button>
    </div>
  );
}

function validateAuthInput(
  mode: AuthMode,
  email: string,
  password: string,
  copy: AuthCopy,
): string | null {
  if (!email.includes("@")) return copy.emailInvalid;
  if (mode === "sign-up" && password.length < 10) return copy.passwordTooShort;
  return null;
}

export function AuthForm({ locale, nextPath }: AuthFormProps) {
  const copy = getAuthCopy(locale);
  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const cleanEmail = email.trim();
    const validationErr = validateAuthInput(mode, cleanEmail, password, copy);
    if (validationErr !== null) {
      setError(validationErr);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await submitAuthRequest(
      mode,
      { name: name.trim(), email: cleanEmail, password },
      copy,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    window.location.assign(resolveSafeNextPath(nextPath, locale));
  }

  return (
    <div className="flex w-full flex-col gap-6 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <AuthModeTabs
        mode={mode}
        copy={copy}
        onSelect={(next) => {
          setMode(next);
          setError(null);
        }}
      />

      <div className="flex flex-col gap-1.5">
        <h1 className="text-h2 font-bold text-ink">
          {mode === "sign-in" ? copy.signInTitle : copy.signUpTitle}
        </h1>
        <p className="text-small text-ink-muted">
          {mode === "sign-in" ? copy.signInLead : copy.signUpLead}
        </p>
      </div>

      {error !== null ? (
        <Notice tone="error">
          <span data-testid="auth-error">{error}</span>
        </Notice>
      ) : null}

      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
        {mode === "sign-up" ? (
          <Field label={copy.nameLabel}>
            <Input
              autoComplete="name"
              placeholder={copy.namePlaceholder}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
        ) : null}
        <Field label={copy.emailLabel} required>
          <Input
            type="email"
            autoComplete="email"
            dir="ltr"
            data-testid="auth-email"
            placeholder={copy.emailPlaceholder}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Field
          label={copy.passwordLabel}
          required
          description={mode === "sign-up" ? copy.passwordHint : undefined}
        >
          <Input
            type="password"
            autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
            dir="ltr"
            data-testid="auth-password"
            placeholder={copy.passwordPlaceholder}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={busy} data-testid="auth-submit" className="w-full">
          {busy ? copy.submitting : mode === "sign-in" ? copy.submitSignIn : copy.submitSignUp}
        </Button>
      </form>
    </div>
  );
}
