import { createAuthClient } from "better-auth/react";

/**
 * Single browser auth client for every Muejam surface. Sessions live in
 * httpOnly cookies managed by Better Auth; no tokens touch browser storage.
 */
export const authClient = createAuthClient({
  basePath: "/api/auth",
  fetchOptions: { credentials: "include" },
});

export const {
  signIn,
  signUp,
  signOut,
  useSession,
  requestPasswordReset,
  resetPassword,
  sendVerificationEmail,
  verifyEmail,
  changePassword,
  updateUser,
} = authClient;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) <= 0x1f) return true;
  }
  return false;
}

export function safeNextPath(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/studio";
  if (value.length > 512 || hasControlCharacter(value)) return "/studio";
  return value;
}

export function currentNextPath(): string {
  if (typeof window === "undefined") return "/studio";
  const next = new URLSearchParams(window.location.search).get("next");
  return safeNextPath(next);
}

export function authErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim().length > 0) return message;
  }
  return "Something went wrong. Please try again.";
}
