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
  type ResetPasswordErrors,
  validateForgotPassword,
  validateResetPassword,
  validateSixDigitCode,
} from "./auth-validation";
import { ForgotOtpVerifyFields } from "./forgot-otp-verify-fields";
import { useResendCooldown } from "./otp-code-field";

const LINK_CLS =
  "mj-focus-ring inline-flex min-h-11 items-center text-small font-semibold text-iris underline-offset-4 hover:underline";

function resolveOtpResetError(copy: AuthCopy, errs: ResetPasswordErrors): string {
  if (errs.password === "password_too_short") return copy.passwordTooShortError;
  if (errs.password === "password_too_long") return copy.passwordTooLongError;
  if (errs.password === "password_complexity") return copy.passwordComplexityError;
  return copy.passwordMismatchError;
}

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

  async function sendOtpRequest(): Promise<void> {
    if (validateForgotPassword({ email }).email) return setError(copy.invalidEmailError);
    setBusy(true);
    setError(null);
    const res = await sendVerificationOtp(email, "reset_password");
    setBusy(false);
    if (!res.ok) {
      setError(resolveAuthFailureMessage(copy, res.kind, res.retryAfterSec));
      if (res.kind === "rate_limited" && res.retryAfterSec) cooldown.start(res.retryAfterSec);
      return;
    }
    setStep("verify");
    cooldown.start();
  }

  async function onReset(event: React.FormEvent) {
    event.preventDefault();
    if (validateSixDigitCode(otp) !== null) return setError(copy.codeInvalidError);
    const errs = validateResetPassword({ mode: "otp", password, confirmPassword: confirm });
    if (hasErrors(errs as Record<string, string | undefined>)) {
      return setError(resolveOtpResetError(copy, errs));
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
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sendOtpRequest();
          }}
        >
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
        <ForgotOtpVerifyFields
          copy={copy}
          otp={otp}
          password={password}
          confirm={confirm}
          busy={busy}
          remainingSec={cooldown.remainingSec}
          onOtp={setOtp}
          onPassword={setPassword}
          onConfirm={setConfirm}
          onResend={() => void sendOtpRequest()}
          onSubmit={(e) => void onReset(e)}
        />
      )}
    </div>
  );
}
