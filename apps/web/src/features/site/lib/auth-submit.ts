import { currentNextPath, requestPasswordReset, signIn, signUp } from "../../auth/auth-client";
import type { AuthMode } from "../data/auth";

export interface AuthFormValues {
  email: string;
  password: string;
  confirm: string;
}

export interface AuthSubmitOutcome {
  readonly redirectTo?: string;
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
    throwOnError(await requestPasswordReset({ email, redirectTo: "/auth/reset-password" }));
    return {};
  }
  if (mode === "sign-up") {
    throwOnError(
      await signUp.email({ email, password: values.password, name: displayNameFor(email) }),
    );
    return {};
  }
  throwOnError(await signIn.email({ email, password: values.password }));
  return { redirectTo: currentNextPath() };
}
