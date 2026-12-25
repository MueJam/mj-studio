import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { AuthShell } from "../../../../../modules/auth/auth-shell";
import { ForgotPasswordForm } from "../../../../../modules/auth/forgot-password-form";

export default async function ForgotPasswordPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <AuthShell locale={locale} routePath="/forgot-password">
      <ForgotPasswordForm locale={locale} />
    </AuthShell>
  );
}
