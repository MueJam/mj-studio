"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../lib/locale";
import { SystemStateView } from "../../../modules/auth/system-state-view";

export default function StudioNotFound() {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";

  return (
    <main
      data-surface="studio"
      data-document="studio"
      className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-4 py-12"
    >
      <SystemStateView locale={locale} kind="not-found" showStudioLink testId="studio-not-found" />
    </main>
  );
}
