import { Notice } from "@muejam/ui";
import { type FormEvent, useEffect, useState } from "react";
import { signIn } from "../../../auth/auth-client";
import {
  OTP_RESEND_COOLDOWN_SEC,
  type OtpPurpose,
  resetPasswordWithOtp,
  sendOtpCode,
  verifyOtpCode,
} from "../../../auth/otp-auth-client";
import { OtpDoneLink, OtpFields } from "./auth-otp-fields";

interface AuthOtpStepProps {
  readonly email: string;
  readonly purpose: OtpPurpose;
  readonly pendingPassword?: string;
  readonly onBack: () => void;
}

async function submitOtpAction(
  purpose: OtpPurpose,
  email: string,
  code: string,
  newPassword: string,
  pendingPassword: string | undefined,
): Promise<{ redirect: boolean; message: string }> {
  if (purpose === "reset_password") {
    await resetPasswordWithOtp(email, code, newPassword);
    return { redirect: false, message: "Password updated. You can sign in now." };
  }
  await verifyOtpCode(email, code, purpose);
  if (pendingPassword !== undefined && pendingPassword.length > 0) {
    const result = await signIn.email({ email, password: pendingPassword });
    if (!result.error) return { redirect: true, message: "" };
  }
  return { redirect: false, message: "Email verified! Open Projects or sign in." };
}

export function AuthOtpStep({ email, purpose, pendingPassword, onBack }: AuthOtpStepProps) {
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [cooldownSec, setCooldownSec] = useState(OTP_RESEND_COOLDOWN_SEC);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const isReset = purpose === "reset_password";

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setTimeout(() => setCooldownSec((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownSec]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await submitOtpAction(purpose, email, code, newPassword, pendingPassword);
      if (outcome.redirect) {
        window.location.assign("/projects");
        return;
      }
      setDone(true);
      setNotice({ tone: "success", text: outcome.message });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Failed." });
    } finally {
      setBusy(false);
    }
  }

  async function handleResend(): Promise<void> {
    if (cooldownSec > 0 || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await sendOtpCode(email, purpose);
      setCooldownSec(OTP_RESEND_COOLDOWN_SEC);
      setNotice({ tone: "success", text: "A fresh 6-digit code was sent to your email." });
    } catch (err) {
      setNotice({ tone: "error", text: err instanceof Error ? err.message : "Resend failed." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth__panel">
      <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="auth-form__head">
          <h2 className="auth-form__kicker">
            {isReset ? "Reset with 6-digit code" : "Verify your email"}
          </h2>
          <p className="auth-form__notice">Enter the 6-digit code sent to {email}.</p>
        </div>
        {notice !== null ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
        {done ? (
          <OtpDoneLink isReset={isReset} />
        ) : (
          <OtpFields
            isReset={isReset}
            code={code}
            newPassword={newPassword}
            busy={busy}
            cooldownSec={cooldownSec}
            onCodeChange={setCode}
            onPasswordChange={setNewPassword}
            onResend={() => void handleResend()}
            onBack={onBack}
          />
        )}
      </form>
    </div>
  );
}
