import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../lib/locale";
import { AuthShell } from "../../../../../../modules/auth/auth-shell";
import { VerifyEmailView } from "../../../../../../modules/auth/verify-email-view";

export default async function VerifyEmailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const errorParam =
    typeof query.error === "string" && query.error.trim().length > 0 ? query.error.trim() : null;

  return (
    <AuthShell locale={locale} routePath="/auth/verify-email">
      <VerifyEmailView locale={locale} errorParam={errorParam} />
    </AuthShell>
  );
}
