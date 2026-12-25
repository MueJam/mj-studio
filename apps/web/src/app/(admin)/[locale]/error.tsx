"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../lib/locale";
import { SystemStateView } from "../../../modules/auth/system-state-view";

export default function AdminError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";

  return (
    <div className="mx-auto flex max-w-xl flex-col justify-center py-12">
      <SystemStateView
        locale={locale}
        kind="error"
        onRetry={reset}
        showStudioLink={false}
        testId="admin-route-error"
      />
    </div>
  );
}
