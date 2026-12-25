"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { resetPasswordWithToken } from "./auth-api";
import { getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { focusElementById, useStripQueryParam } from "./auth-focus";
import { AuthNotice } from "./auth-notice";
import { hasErrors, type ResetPasswordErrors, validateResetPassword } from "./auth-validation";
import { PasswordField } from "./password-field";
import { ResetStateCard } from "./reset-state-card";

export interface ResetPasswordFormProps {
  readonly locale: Locale;
  /** Passed from Server Component `searchParams` so StrictMode double-effects never wipe it. */
  readonly initialToken: string;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function ResetPasswordForm({ locale, initialToken }: ResetPasswordFormProps) {
  const copy = getAuthCopy(locale);
  const [token] = useState(initialToken.trim());
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<ResetPasswordErrors>({});
  const [formError, setFormError] = useState<{ text: string; expired: boolean } | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  useStripQueryParam("token");

  if (token.length === 0) {
    return (
      <ResetStateCard
        title={copy.tokenMissingTitle}
        tone="error"
        message={copy.tokenMissingBody}
        testId="reset-missing-token"
        href={`/${locale}/forgot-password`}
        linkLabel={copy.requestNewResetLink}
      />
    );
  }
  if (done) {
    return (
      <ResetStateCard
        title={copy.resetTitle}
        tone="success"
        message={copy.passwordResetSuccessNotice}
        testId="reset-success"
        href={`/${locale}/sign-in?reset=1`}
        linkLabel={copy.signInLink}
        focusOnMount
      />
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const errors = validateResetPassword({ mode: "token", password, confirmPassword });
    setFieldErrors(errors);
    if (hasErrors(errors as Record<string, string | undefined>)) {
      focusElementById(errors.password ? "reset-password" : "reset-confirm");
      return;
    }
    setBusy(true);
    setFormError(null);
    const result = await resetPasswordWithToken(token, password);
    setBusy(false);
    if (result.ok) {
      setDone(true);
      return;
    }
    setFormError({
      text: resolveAuthFailureMessage(copy, result.kind, result.retryAfterSec),
      expired: result.kind === "invalid_or_expired_token",
    });
  }

  const passwordErr =
    fieldErrors.password === "password_too_short"
      ? copy.passwordTooShortError
      : fieldErrors.password === "password_too_long"
        ? copy.passwordTooLongError
        : undefined;

  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">{copy.resetTitle}</h1>
        <p className="m-0 text-small text-ink-muted">{copy.resetLead}</p>
      </div>
      {formError !== null ? (
        <AuthNotice tone="error" message={formError.text} testId="reset-error" focusOnMount />
      ) : null}
      {formError?.expired ? (
        <Link href={`/${locale}/forgot-password`} className={LINK_CLS}>
          {copy.requestNewResetLink}
        </Link>
      ) : null}
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
        <PasswordField
          id="reset-password"
          label={copy.newPasswordLabel}
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder={copy.passwordPlaceholder}
          description={copy.passwordHint}
          error={passwordErr}
          showLabel={copy.showPassword}
          hideLabel={copy.hidePassword}
          testId="reset-password-input"
        />
        <PasswordField
          id="reset-confirm"
          label={copy.confirmPasswordLabel}
          value={confirmPassword}
          onChange={setConfirmPassword}
          autoComplete="new-password"
          placeholder={copy.confirmPasswordPlaceholder}
          error={fieldErrors.confirmPassword ? copy.passwordMismatchError : undefined}
          showLabel={copy.showPassword}
          hideLabel={copy.hidePassword}
          testId="reset-confirm-input"
        />
        <Button
          type="submit"
          loading={busy}
          loadingLabel={copy.submitting}
          data-testid="reset-submit"
          className="w-full"
        >
          {copy.submitReset}
        </Button>
      </form>
    </div>
  );
}
