"use client";

import { Button } from "../../components/ui";
import type { AuthCopy } from "./auth-copy";
import { OtpCodeField, ResendCooldownText } from "./otp-code-field";
import { PasswordField } from "./password-field";

export function ForgotOtpVerifyFields({
  copy,
  otp,
  password,
  confirm,
  busy,
  remainingSec,
  onOtp,
  onPassword,
  onConfirm,
  onResend,
  onSubmit,
}: {
  readonly copy: AuthCopy;
  readonly otp: string;
  readonly password: string;
  readonly confirm: string;
  readonly busy: boolean;
  readonly remainingSec: number;
  readonly onOtp: (v: string) => void;
  readonly onPassword: (v: string) => void;
  readonly onConfirm: (v: string) => void;
  readonly onResend: () => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}) {
  return (
    <form noValidate className="flex flex-col gap-4" onSubmit={onSubmit}>
      <OtpCodeField
        id="forgot-otp-code"
        label={copy.codeLabel}
        value={otp}
        onChange={onOtp}
        placeholder={copy.codePlaceholder}
        hint={copy.codeHint}
        testId="forgot-otp-code"
      />
      <PasswordField
        id="forgot-otp-pass"
        label={copy.newPasswordLabel}
        value={password}
        onChange={onPassword}
        autoComplete="new-password"
        description={copy.otpPasswordHint}
        showLabel={copy.showPassword}
        hideLabel={copy.hidePassword}
        testId="forgot-otp-pass"
      />
      <PasswordField
        id="forgot-otp-confirm"
        label={copy.confirmPasswordLabel}
        value={confirm}
        onChange={onConfirm}
        autoComplete="new-password"
        showLabel={copy.showPassword}
        hideLabel={copy.hidePassword}
        testId="forgot-otp-confirm"
      />
      <Button
        type="submit"
        loading={busy}
        loadingLabel={copy.submitting}
        className="w-full"
        data-testid="forgot-otp-submit"
      >
        {copy.submitReset}
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={busy || remainingSec > 0}
        onClick={onResend}
        className="w-full"
        data-testid="forgot-otp-resend"
      >
        {copy.resendCode}
      </Button>
      <ResendCooldownText
        remainingSec={remainingSec}
        template={copy.resendCooldownTemplate}
        readyText={copy.resendReadyStatus}
      />
    </form>
  );
}
