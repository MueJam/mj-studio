"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { resetPasswordWithOtp, sendVerificationOtp } from "./auth-api";
import { type AuthCopy, resolveAuthFailureMessage } from "./auth-copy";
import { AuthNotice } from "./auth-notice";
import {
  hasErrors,
  validateForgotPassword,
  validateResetPassword,
  validateSixDigitCode,
} from "./auth-validation";
import { OtpCodeField, ResendCooldownText, useResendCooldown } from "./otp-code-field";
import { PasswordField } from "./password-field";

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

export function ForgotOtpPanel({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: AuthCopy;
}) {
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [step, setStep] = useState<"request" | "verify" | "done">("request");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cooldown = useResendCooldown(0);

  async function onSendOtp(event: React.FormEvent) {
    event.preventDefault();
    if (validateForgotPassword({ email }).email) return setError(copy.invalidEmailError);
    setBusy(true);
    setError(null);
    const res = await sendVerificationOtp(email, "reset_password");
    setBusy(false);
    if (!res.ok) return setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
    setStep("verify");
    cooldown.start(undefined, copy.codeSentNotice);
  }

  async function onReset(event: React.FormEvent) {
    event.preventDefault();
    if (validateSixDigitCode(otp) !== null) return setError(copy.codeInvalidError);
    const errs = validateResetPassword({ mode: "otp", password, confirmPassword: confirm });
    if (hasErrors(errs as Record<string, string | undefined>)) {
      return setError(
        errs.password === "password_complexity"
          ? copy.passwordComplexityError
          : copy.passwordMismatchError,
      );
    }
    setBusy(true);
    setError(null);
    const res = await resetPasswordWithOtp(email, otp, password);
    setBusy(false);
    if (!res.ok) return setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
    setStep("done");
  }

  if (step === "done") {
    return (
      <div className="flex flex-col gap-4 pt-2">
        <AuthNotice
          tone="success"
          message={copy.passwordResetSuccessNotice}
          testId="otp-reset-done"
        />
        <Link href={`/${locale}/sign-in?reset=1`} className={LINK_CLS}>
          {copy.signInLink}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pt-2">
      {error ? (
        <AuthNotice tone="error" message={error} testId="otp-reset-error" focusOnMount />
      ) : null}
      {step === "verify" ? <AuthNotice tone="info" message={copy.codeSentNotice} /> : null}
      {step === "request" ? (
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void onSendOtp(e)}>
          <Field id="forgot-otp-email" label={copy.emailLabel} required>
            <Input
              type="email"
              autoComplete="email"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" loading={busy} loadingLabel={copy.submitting} className="w-full">
            {copy.submitSendCode}
          </Button>
        </form>
      ) : (
        <form noValidate className="flex flex-col gap-4" onSubmit={(e) => void onReset(e)}>
          <OtpCodeField
            id="forgot-otp-code"
            label={copy.codeLabel}
            value={otp}
            onChange={setOtp}
            placeholder={copy.codePlaceholder}
            hint={copy.codeHint}
          />
          <PasswordField
            id="forgot-otp-pass"
            label={copy.newPasswordLabel}
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            description={copy.otpPasswordHint}
            showLabel={copy.showPassword}
            hideLabel={copy.hidePassword}
          />
          <PasswordField
            id="forgot-otp-confirm"
            label={copy.confirmPasswordLabel}
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            showLabel={copy.showPassword}
            hideLabel={copy.hidePassword}
          />
          <Button type="submit" loading={busy} loadingLabel={copy.submitting} className="w-full">
            {copy.submitReset}
          </Button>
          <ResendCooldownText
            remainingSec={cooldown.remainingSec}
            template={copy.resendCooldownTemplate}
            readyText={copy.resendReadyStatus}
          />
        </form>
      )}
    </div>
  );
}
