"use client";

import { usePathname } from "next/navigation";
import type { Locale } from "../../../../lib/locale";

const ERROR_COPY: Readonly<
  Record<Locale, { readonly title: string; readonly body: string; readonly retry: string }>
> = {
  en: {
    title: "Something went wrong",
    body: "We hit an unexpected error while loading this page. Please try again.",
    retry: "Retry",
  },
  ar: {
    title: "حدث خطأ غير متوقع",
    body: "واجهنا مشكلة أثناء تحميل الصفحة. جرّب مرة أخرى بعد قليل.",
    retry: "إعادة المحاولة",
  },
};

export default function MarketingError({
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  const pathname = usePathname() ?? "";
  const locale: Locale = pathname === "/ar" || pathname.startsWith("/ar/") ? "ar" : "en";
  const copy = ERROR_COPY[locale];

  return (
    <section className="mx-auto flex w-full max-w-3xl flex-col px-4 py-16 sm:px-6 lg:px-8">
      <section
        role="alert"
        className="flex w-full flex-col items-start gap-4 border-2 border-status-error-border bg-status-error-bg p-6 text-start text-status-error-fg"
      >
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 text-h2 font-bold">{copy.title}</h1>
          <p className="m-0 max-w-prose text-body">{copy.body}</p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-5 text-base font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.retry}
        </button>
      </section>
    </section>
  );
}
