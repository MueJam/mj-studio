"use client";

import type { Locale } from "../../../lib/locale";

export type LogoutResult = { readonly ok: true } | { readonly ok: false };

/**
 * Calls `POST /api/auth/logout` and hard-navigates to `/{locale}/sign-in` on success
 * so all authenticated client state and cached RSC views clear completely.
 */
export async function performWorkspaceLogout(
  locale: Locale,
  fetchImpl: typeof fetch = fetch,
): Promise<LogoutResult> {
  try {
    const res = await fetchImpl("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin",
    });
    if (!res.ok) return { ok: false };
    window.location.assign(`/${locale}/sign-in`);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
