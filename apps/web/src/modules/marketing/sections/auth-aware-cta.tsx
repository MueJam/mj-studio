"use client";

import { useEffect, useState } from "react";
import type { Locale } from "../../../lib/locale";

export function useSessionSignedIn(): boolean {
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    let active = true;
    void fetch("/api/auth/get-session", { method: "GET", credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { user?: unknown } | null) => {
        if (active) setSignedIn(Boolean(data?.user));
      })
      .catch(() => {
        if (active) setSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, []);
  return signedIn;
}

export function AuthAwareHeaderAction({
  locale,
  signInLabel,
}: {
  readonly locale: Locale;
  readonly signInLabel: string;
}) {
  const signedIn = useSessionSignedIn();
  const projectsLabel = locale === "ar" ? "مشاريعي" : "My Projects";
  return (
    <a
      href={signedIn ? `/${locale}/projects` : `/${locale}/login?next=/${locale}/projects`}
      data-testid={signedIn ? "header-my-projects" : "header-sign-in"}
      className="mj-focus-ring inline-flex min-h-11 items-center whitespace-nowrap border-2 border-border bg-paper px-4 text-small font-semibold text-ink transition-colors duration-150 hover:bg-ink hover:text-paper motion-reduce:transition-none"
    >
      {signedIn ? projectsLabel : signInLabel}
    </a>
  );
}

export function AuthAwareHeroCta({
  locale,
  primaryLabel,
}: {
  readonly locale: Locale;
  readonly primaryLabel: string;
}) {
  const signedIn = useSessionSignedIn();
  const href = signedIn ? `/${locale}/projects` : `/${locale}/login?next=/${locale}/projects`;
  const label = signedIn ? (locale === "ar" ? "مشاريعي" : "My Projects") : primaryLabel;
  return (
    <a
      data-testid="go-studio"
      href={href}
      className="mj-focus-ring inline-flex min-h-12 items-center justify-center border-2 border-border bg-iris px-6 text-base font-semibold text-on-iris transition-colors duration-150 hover:bg-iris-pressed motion-reduce:transition-none"
    >
      {label}
    </a>
  );
}
