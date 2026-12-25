"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { signInWithEmail } from "./auth-api";
import { getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { focusElementById } from "./auth-focus";
import { AuthNotice } from "./auth-notice";
import {
  buildAuthQuery,
  hasErrors,
  resolveSafeAuthNext,
  type SignInErrors,
  validateSignIn,
} from "./auth-validation";
import { MfaChallengeForm } from "./mfa-challenge-form";
import { PasswordField } from "./password-field";

export interface SignInFormProps {
  readonly locale: Locale;
  readonly nextPath?: string;
  readonly banner?: "verified" | "reset" | null;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function SignInForm({ locale, nextPath, banner = null }: SignInFormProps) {
  const copy = getAuthCopy(locale);
  const safeNext = resolveSafeAuthNext(nextPath, locale);
  const nextQuery = buildAuthQuery(nextPath, locale);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SignInErrors>({});
  const [formError, setFormError] = useState<{ text: string; needsVerify: boolean } | null>(null);
  const [mfaStep, setMfaStep] = useState(false);
  const [busy, setBusy] = useState(false);

  if (mfaStep) return <MfaChallengeForm locale={locale} nextPath={safeNext} />;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const errors = validateSignIn({ email, password });
    setFieldErrors(errors);
    if (hasErrors(errors as Record<string, string | undefined>)) {
      focusElementById(errors.email ? "signin-email" : "signin-password");
      return;
    }
    setBusy(true);
    setFormError(null);
    const result = await signInWithEmail(email, password);
    setBusy(false);
    if (result.ok) {
      window.location.assign(safeNext);
      return;
    }
    if (result.kind === "mfa_required") {
      setMfaStep(true);
      return;
    }
    setFormError({
      text: resolveAuthFailureMessage(copy, result.kind, result.retryAfterSec),
      needsVerify: result.kind === "email_not_verified",
    });
  }

  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">{copy.signInTitle}</h1>
        <p className="m-0 text-small text-ink-muted">{copy.signInLead}</p>
      </div>
      {banner === "verified" ? (
        <AuthNotice tone="success" message={copy.emailVerifiedBanner} testId="auth-banner" />
      ) : null}
      {banner === "reset" ? (
        <AuthNotice tone="success" message={copy.passwordResetSuccessNotice} testId="auth-banner" />
      ) : null}
      {formError !== null ? (
        <AuthNotice tone="error" message={formError.text} testId="auth-error" focusOnMount />
      ) : null}
      {formError?.needsVerify ? (
        <Link href={`/${locale}/auth/verify-email`} className={LINK_CLS}>
          {copy.goToVerifyLink}
        </Link>
      ) : null}
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
        <Field
          id="signin-email"
          label={copy.emailLabel}
          error={fieldErrors.email ? copy.invalidEmailError : undefined}
          required
        >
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
        <PasswordField
          id="signin-password"
          label={copy.passwordLabel}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          placeholder={copy.passwordPlaceholder}
          error={fieldErrors.password ? copy.passwordRequiredError : undefined}
          showLabel={copy.showPassword}
          hideLabel={copy.hidePassword}
          testId="auth-password"
        />
        <div className="flex justify-end">
          <Link href={`/${locale}/forgot-password`} className={LINK_CLS}>
            {copy.forgotLink}
          </Link>
        </div>
        <Button
          type="submit"
          loading={busy}
          loadingLabel={copy.submitting}
          data-testid="auth-submit"
          className="w-full"
        >
          {copy.submitSignIn}
        </Button>
      </form>
      <p className="m-0 flex flex-wrap items-center gap-1.5 text-small text-ink-muted">
        <span>{copy.noAccountPrompt}</span>
        <Link href={`/${locale}/sign-up${nextQuery}`} className={LINK_CLS}>
          {copy.createAccountLink}
        </Link>
      </p>
    </div>
  );
}
