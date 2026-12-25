"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../lib/locale";
import { SystemStateView } from "../../../modules/auth/system-state-view";

export default function AppNotFound() {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";

  return (
    <main
      data-surface="app"
      className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-4 py-12"
    >
      <SystemStateView locale={locale} kind="not-found" showStudioLink testId="app-not-found" />
    </main>
  );
}
