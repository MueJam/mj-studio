"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { sendVerificationOtp, verifyEmailOtp } from "./auth-api";
import { getAuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { focusElementById } from "./auth-focus";
import { AuthNotice } from "./auth-notice";
import { isValidEmail, validateSixDigitCode } from "./auth-validation";
import { OtpCodeField, ResendCooldownText, useResendCooldown } from "./otp-code-field";
import { ResetStateCard } from "./reset-state-card";

export interface VerifyEmailViewProps {
  readonly locale: Locale;
  /** Better Auth callback passes only `?error=` on failure; this view never consumes link tokens. */
  readonly errorParam: string | null;
}

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function VerifyEmailView({ locale, errorParam }: VerifyEmailViewProps) {
  const copy = getAuthCopy(locale);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useResendCooldown(0);

  async function handleSendOtp() {
    if (!isValidEmail(email)) {
      setError(copy.invalidEmailError);
      focusElementById("verify-email-input");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await sendVerificationOtp(email, "verify_email");
    setBusy(false);
    if (!res.ok) {
      setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
      if (res.kind === "rate_limited" && res.retryAfterSec) cooldown.start(res.retryAfterSec);
      return;
    }
    setCodeSent(true);
    cooldown.start(undefined, copy.codeSentNotice);
  }

  async function handleVerify(event: React.FormEvent) {
    event.preventDefault();
    if (!isValidEmail(email)) return setError(copy.invalidEmailError);
    if (validateSixDigitCode(code) !== null) return setError(copy.codeInvalidError);
    setBusy(true);
    setError(null);
    const res = await verifyEmailOtp(email, code, "verify_email");
    setBusy(false);
    if (!res.ok) return setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
    setVerified(true);
  }

  if (verified) {
    return (
      <ResetStateCard
        title={copy.verifyTitle}
        tone="success"
        message={copy.verificationCompleteNotice}
        testId="verify-success"
        href={`/${locale}/sign-in?verified=1`}
        linkLabel={copy.signInLink}
        focusOnMount
      />
    );
  }

  return (
    <div className="flex w-full flex-col gap-5 border-2 border-border bg-paper-raised p-6 sm:p-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-h2 font-bold text-ink">
          {errorParam ? copy.verifyExpiredTitle : copy.verifyTitle}
        </h1>
        <p className="m-0 text-small text-ink-muted">
          {errorParam ? copy.verifyExpiredBody : copy.verifyLead}
        </p>
      </div>
      {errorParam && error === null ? (
        <AuthNotice tone="error" message={copy.verifyExpiredBody} testId="verify-link-error" />
      ) : null}
      {error !== null ? (
        <AuthNotice tone="error" message={error} testId="verify-error" focusOnMount />
      ) : null}
      {codeSent ? (
        <AuthNotice tone="success" message={copy.codeSentNotice} testId="verify-code-sent" />
      ) : null}
      <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void handleVerify(e)}>
        <Field id="verify-email-input" label={copy.emailLabel} required>
          <Input
            type="email"
            autoComplete="email"
            dir="ltr"
            data-testid="verify-email"
            placeholder={copy.emailPlaceholder}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Field>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || cooldown.remainingSec > 0}
          onClick={() => void handleSendOtp()}
          data-testid="verify-resend"
          className="w-full"
        >
          {copy.resendCode}
        </Button>
        <ResendCooldownText
          remainingSec={cooldown.remainingSec}
          template={copy.resendCooldownTemplate}
          readyText={copy.resendReadyStatus}
        />
        <OtpCodeField
          id="verify-otp-code"
          label={copy.codeLabel}
          value={code}
          onChange={setCode}
          placeholder={copy.codePlaceholder}
          hint={copy.codeHint}
          testId="verify-code"
        />
        <Button
          type="submit"
          loading={busy}
          loadingLabel={copy.submitting}
          data-testid="verify-submit"
          className="w-full"
        >
          {copy.submitVerifyCode}
        </Button>
      </form>
      <Link href={`/${locale}/sign-in`} className={LINK_CLS}>
        {copy.signInLink}
      </Link>
    </div>
  );
}
