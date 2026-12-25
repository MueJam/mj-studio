"use client";

import { usePathname } from "next/navigation";
import { EmptyState } from "../../../../../components/ui";
import type { Locale } from "../../../../../lib/locale";
import { getStudioCopy } from "../../../../../modules/studio/runtime-bridge/studio-copy";

export default function StudioProjectNotFound() {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";
  const copy = getStudioCopy(locale);

  return (
    <main
      data-surface="studio"
      data-document="studio"
      data-testid="studio-route-not-found"
      className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-12"
    >
      <h1 className="sr-only">{copy.notFoundTitle}</h1>
      <EmptyState
        title={copy.notFoundTitle}
        description={copy.cloudNotFoundBody}
        action={
          <div className="flex flex-wrap gap-3">
            <a
              data-testid="go-site"
              className="inline-flex min-h-11 items-center rounded-md border border-border bg-paper-raised px-4 text-sm font-semibold text-ink underline-offset-4 hover:bg-paper-deep focus-visible:outline-2 focus-visible:outline-focus"
              href={`/${locale}`}
            >
              {copy.backToSite}
            </a>
            <a
              className="inline-flex min-h-11 items-center rounded-md bg-iris px-4 text-sm font-semibold text-on-iris focus-visible:outline-2 focus-visible:outline-focus"
              href={`/${locale}/studio`}
            >
              {copy.openStudio}
            </a>
          </div>
        }
      />
    </main>
  );
}
