"use client";

import Link from "next/link";
import { useState } from "react";
import type { Locale } from "../../lib/locale";
import { signUpWithEmail } from "./auth-api";
import { getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { focusElementById } from "./auth-focus";
import { AuthNotice } from "./auth-notice";
import { buildAuthQuery, hasErrors, type SignUpErrors, validateSignUp } from "./auth-validation";
import { ResetStateCard } from "./reset-state-card";
import { SignUpFields } from "./sign-up-fields";

export interface SignUpFormProps {
  readonly locale: Locale;
  readonly nextPath?: string;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

function firstSignUpErrorId(errors: SignUpErrors): string {
  if (errors.email) return "signup-email";
  if (errors.password) return "signup-password";
  return "signup-confirm";
}

export function SignUpForm({ locale, nextPath }: SignUpFormProps) {
  const copy = getAuthCopy(locale);
  const nextQuery = buildAuthQuery(nextPath, locale);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<SignUpErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (done) {
    return (
      <ResetStateCard
        title={copy.verifyTitle}
        tone="success"
        message={copy.verificationSentNotice}
        testId="auth-success"
        href={`/${locale}/auth/verify-email`}
        linkLabel={copy.goToVerifyLink}
        focusOnMount
      />
    );
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const errors = validateSignUp({ name, email, password, confirmPassword });
    setFieldErrors(errors);
    if (hasErrors(errors as Record<string, string | undefined>)) {
      return focusElementById(firstSignUpErrorId(errors));
    }
    setBusy(true);
    setFormError(null);
    const result = await signUpWithEmail(name, email, password, locale);
    setBusy(false);
    if (result.ok) return setDone(true);
    setFormError(resolveAuthFailureMessage(copy, result.kind, result.retryAfterSec));
  }

  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">{copy.signUpTitle}</h1>
        <p className="m-0 text-small text-ink-muted">{copy.signUpLead}</p>
      </div>
      {formError ? (
        <AuthNotice tone="error" message={formError} testId="auth-error" focusOnMount />
      ) : null}
      <SignUpFields
        copy={copy}
        name={name}
        email={email}
        password={password}
        confirmPassword={confirmPassword}
        fieldErrors={fieldErrors}
        busy={busy}
        onName={setName}
        onEmail={setEmail}
        onPassword={setPassword}
        onConfirm={setConfirmPassword}
        onSubmit={(e) => void handleSubmit(e)}
      />
      <p className="m-0 flex flex-wrap items-center gap-1.5 text-small text-ink-muted">
        <span>{copy.haveAccountPrompt}</span>
        <Link href={`/${locale}/sign-in${nextQuery}`} className={LINK_CLS}>
          {copy.signInLink}
        </Link>
      </p>
    </div>
  );
}
