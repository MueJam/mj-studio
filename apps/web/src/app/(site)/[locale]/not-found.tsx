"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../lib/locale";
import { SystemStateView } from "../../../modules/auth/system-state-view";

export default function SiteNotFound() {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col px-4 py-20 sm:px-6 lg:px-8">
      <SystemStateView locale={locale} kind="not-found" showStudioLink testId="site-not-found" />
    </section>
  );
}
