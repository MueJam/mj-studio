"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type Locale, localizePath } from "../../../lib/locale";

const NOT_FOUND_COPY: Readonly<
  Record<
    Locale,
    {
      readonly title: string;
      readonly body: string;
      readonly backHome: string;
      readonly openStudio: string;
    }
  >
> = {
  en: {
    title: "Page not found",
    body: "We could not find the page you requested. Return home or open the Studio editor.",
    backHome: "Back to home",
    openStudio: "Open Studio",
  },
  ar: {
    title: "الصفحة غير موجودة",
    body: "لم نتمكن من العثور على الصفحة التي تبحث عنها. ارجع للرئيسية أو افتح الاستوديو.",
    backHome: "العودة إلى الرئيسية",
    openStudio: "افتح الاستوديو",
  },
};

export default function SiteNotFound() {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";
  const copy = NOT_FOUND_COPY[locale];

  return (
    <section
      data-testid="site-not-found"
      className="mx-auto flex w-full max-w-3xl flex-col items-start gap-6 px-4 py-20 sm:px-6 lg:px-8"
    >
      <h1 className="m-0 text-h1 font-bold text-ink">{copy.title}</h1>
      <p className="m-0 max-w-xl text-lead leading-relaxed text-ink">{copy.body}</p>
      <div className="flex flex-wrap gap-3 pt-2">
        <Link
          href={localizePath(locale, "/")}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-iris px-5 text-base font-semibold text-on-iris hover:bg-iris-pressed"
        >
          {copy.backHome}
        </Link>
        <a
          href={localizePath(locale, "/studio")}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-5 text-base font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.openStudio}
        </a>
      </div>
    </section>
  );
}
