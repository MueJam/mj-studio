import {
  AUTH_ERRORS,
  AUTH_MIN_PASSWORD_LENGTH,
  type AuthErrorCode,
  type AuthField,
  type AuthMode,
} from "../data/auth";

export interface AuthInput {
  email: string;
  password?: string;
  confirm?: string;
}

export type AuthFieldErrors = Partial<Record<AuthField, AuthErrorCode>>;

export interface ValidatedAuth {
  email: string;
  password?: string;
}

export interface AuthValidationResult {
  errors: AuthFieldErrors;
  value?: ValidatedAuth;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LEN = 254;

/** Order fields so error focus always lands on the first invalid control. */
export function authFieldOrder(mode: AuthMode): AuthField[] {
  if (mode === "forgot-password") return ["email"];
  if (mode === "sign-up") return ["email", "password", "confirm"];
  return ["email", "password"];
}

function emailError(email: string): AuthErrorCode | undefined {
  if (!email) return "email_required";
  if (email.length > MAX_EMAIL_LEN) return "email_too_long";
  if (!EMAIL_PATTERN.test(email)) return "email_invalid";
  return undefined;
}

function passwordError(mode: AuthMode, password: string): AuthErrorCode | undefined {
  if (mode === "forgot-password") return undefined;
  if (!password) return "password_required";
  if (mode === "sign-up" && password.length < AUTH_MIN_PASSWORD_LENGTH) {
    return "password_too_short";
  }
  return undefined;
}

function confirmError(
  mode: AuthMode,
  confirm: string,
  password: string,
): AuthErrorCode | undefined {
  if (mode !== "sign-up") return undefined;
  if (!confirm) return "confirm_required";
  if (confirm !== password) return "confirm_mismatch";
  return undefined;
}

/**
 * Pure validation shared by the auth preview pages and unit tests.
 * It never persists or transmits the returned values.
 */
export function validateAuth(mode: AuthMode, input: AuthInput): AuthValidationResult {
  const email = (input.email ?? "").trim();
  const password = input.password ?? "";
  const confirm = input.confirm ?? "";
  const errors: AuthFieldErrors = {};
  const emailCode = emailError(email);
  const passwordCode = passwordError(mode, password);
  const confirmCode = confirmError(mode, confirm, password);

  if (emailCode) errors.email = emailCode;
  if (passwordCode) errors.password = passwordCode;
  if (confirmCode) errors.confirm = confirmCode;

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    value: mode === "forgot-password" ? { email } : { email, password },
  };
}

export function authErrorMessage(code: AuthErrorCode): string {
  return AUTH_ERRORS[code];
}

export function firstInvalidAuthField(errors: AuthFieldErrors, mode: AuthMode): AuthField | null {
  for (const field of authFieldOrder(mode)) {
    if (errors[field]) return field;
  }
  return null;
}
