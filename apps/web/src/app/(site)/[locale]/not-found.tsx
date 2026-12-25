"use client";

import { usePathname } from "next/navigation";

const COPY = {
  en: {
    title: "Page not found",
    body: "We could not find the page you requested. Return home or open the Studio editor.",
    backHome: "Back home",
    openStudio: "Open Studio",
  },
  ar: {
    title: "الصفحة غير موجودة",
    body: "لم نتمكن من العثور على الصفحة التي تبحث عنها. ارجع للرئيسية أو افتح الاستوديو.",
    backHome: "العودة للرئيسية",
    openStudio: "افتح الاستوديو",
  },
} as const;

export default function SiteNotFound() {
  const pathname = usePathname() ?? "";
  const locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";
  const copy = COPY[locale];

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col px-4 py-20 sm:px-6 lg:px-8">
      <section
        role="status"
        data-testid="site-not-found"
        className="flex w-full flex-col items-start gap-4 border-2 border-status-info-border bg-status-info-bg p-6 text-start text-status-info-fg"
      >
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-h2 font-bold">{copy.title}</h1>
          <p className="m-0 max-w-prose text-body">{copy.body}</p>
        </div>
        <div className="flex flex-wrap gap-3 pt-1">
          <a
            href={`/${locale}`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-5 text-base font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {copy.backHome}
          </a>
          <a
            href={`/${locale}/studio`}
            className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-5 text-base font-semibold text-ink hover:bg-paper-deep"
          >
            {copy.openStudio}
          </a>
        </div>
      </section>
    </section>
  );
}
