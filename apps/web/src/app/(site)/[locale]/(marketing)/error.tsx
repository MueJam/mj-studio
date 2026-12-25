"use client";

import { usePathname } from "next/navigation";
import { Button } from "../../../../components/ui/button";
import { ErrorState } from "../../../../components/ui/state-messages";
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
      <ErrorState
        title={copy.title}
        description={copy.body}
        action={
          <Button type="button" variant="secondary" onClick={reset}>
            {copy.retry}
          </Button>
        }
      />
    </section>
  );
}
