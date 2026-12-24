import { currentNextPath, signIn, signUp } from "../../auth/auth-client";
import { type OtpPurpose, sendOtpCode } from "../../auth/otp-auth-client";
import type { AuthMode } from "../data/auth";

export interface AuthFormValues {
  email: string;
  password: string;
  confirm: string;
}

export interface AuthSubmitOutcome {
  readonly redirectTo?: string;
  readonly otpEmail?: string;
  readonly otpPurpose?: OtpPurpose;
  readonly pendingPassword?: string;
}

function displayNameFor(email: string): string {
  const local = email.split("@")[0]?.trim() ?? "";
  return local.length > 0 ? local.slice(0, 80) : "Creator";
}

function throwOnError(result: { readonly error?: unknown }): void {
  if (result.error) throw result.error;
}

export async function submitAuthCredentials(
  mode: AuthMode,
  values: AuthFormValues,
): Promise<AuthSubmitOutcome> {
  const email = values.email.trim();
  if (mode === "forgot-password") {
    await sendOtpCode(email, "reset_password");
    return { otpEmail: email, otpPurpose: "reset_password" };
  }
  if (mode === "sign-up") {
    throwOnError(
      await signUp.email({ email, password: values.password, name: displayNameFor(email) }),
    );
    try {
      await sendOtpCode(email, "verify_email");
    } catch {
      // Better Auth already sent a verification link; user can resend OTP from the next step.
    }
    return { otpEmail: email, otpPurpose: "verify_email", pendingPassword: values.password };
  }
  throwOnError(await signIn.email({ email, password: values.password }));
  return { redirectTo: currentNextPath() };
}
