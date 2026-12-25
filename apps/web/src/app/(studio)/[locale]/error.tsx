"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../lib/locale";
import { SystemStateView } from "../../../modules/auth/system-state-view";

export default function StudioError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";

  return (
    <main
      data-surface="studio"
      data-document="studio"
      className="mx-auto flex min-h-dvh w-full max-w-xl flex-col justify-center px-4 py-12"
    >
      <SystemStateView
        locale={locale}
        kind="error"
        onRetry={reset}
        showStudioLink
        testId="studio-route-error"
      />
    </main>
  );
}
