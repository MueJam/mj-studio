export type OtpPurpose = "verify_email" | "reset_password" | "login";

export const OTP_RESEND_COOLDOWN_SEC = 60;

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data: unknown = await res.json();
    if (data !== null && typeof data === "object" && "error" in data) {
      const err = (data as { error?: { message?: unknown } }).error;
      if (typeof err?.message === "string" && err.message.length > 0) return err.message;
    }
  } catch {
    // Use fallback message when body is not JSON.
  }
  return fallback;
}

export async function sendOtpCode(email: string, purpose: OtpPurpose): Promise<void> {
  const res = await fetch("/api/auth/send-otp", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), purpose }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Could not send verification code."));
  }
}

export async function verifyOtpCode(
  email: string,
  code: string,
  purpose: OtpPurpose = "verify_email",
): Promise<void> {
  const res = await fetch("/api/auth/verify-otp", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), code: code.trim(), purpose }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Invalid or expired verification code."));
  }
}

export async function resetPasswordWithOtp(
  email: string,
  otp: string,
  newPassword: string,
): Promise<void> {
  const res = await fetch("/api/auth/reset-password", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim(), newPassword }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res, "Could not reset password with that code."));
  }
}
