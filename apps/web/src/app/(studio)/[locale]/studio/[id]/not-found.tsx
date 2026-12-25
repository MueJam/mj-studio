"use client";

import { Inbox } from "lucide-react";
import { usePathname } from "next/navigation";
import { TONE_CLASSES } from "../../../../../components/ui/styles";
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
      <div
        role="status"
        className={`flex flex-col items-start gap-3 border-2 p-5 text-start ${TONE_CLASSES.info}`}
      >
        <Inbox aria-hidden="true" className="size-6 shrink-0" />
        <div className="flex flex-col gap-1">
          <h1 className="text-h3 font-semibold">{copy.notFoundTitle}</h1>
          <p className="max-w-prose text-body">{copy.cloudNotFoundBody}</p>
        </div>
        <div className="flex flex-wrap gap-3 pt-1">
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
      </div>
    </main>
  );
}
