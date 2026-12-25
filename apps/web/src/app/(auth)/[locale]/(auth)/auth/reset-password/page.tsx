import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../lib/locale";
import { AuthShell } from "../../../../../../modules/auth/auth-shell";
import { ResetPasswordForm } from "../../../../../../modules/auth/reset-password-form";

export default async function ResetPasswordPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ token?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const initialToken = typeof query.token === "string" ? query.token : "";

  return (
    <AuthShell locale={locale} routePath="/auth/reset-password">
      <ResetPasswordForm locale={locale} initialToken={initialToken} />
    </AuthShell>
  );
}
