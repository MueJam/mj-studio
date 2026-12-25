import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { getAuthCopy, resolveSafeNextPath } from "../../../../../modules/auth/auth-copy";
import { AuthForm } from "../../../../../modules/auth/auth-form";

export default async function SignInPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const resolvedSearch = await searchParams;
  const copy = getAuthCopy(locale);
  const safeNext = resolveSafeNextPath(resolvedSearch.next, locale);

  return (
    <main
      data-surface="auth"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-12"
    >
      <a
        href={`/${locale}`}
        className="inline-flex min-h-11 items-center self-start text-lg font-bold tracking-tight text-ink hover:text-iris"
      >
        {copy.brand}
      </a>
      <AuthForm locale={locale} nextPath={safeNext} />
      <a
        href={`/${locale}`}
        className="inline-flex min-h-11 items-center self-start text-small font-semibold text-ink-muted hover:text-ink"
      >
        {copy.backHome}
      </a>
    </main>
  );
}
