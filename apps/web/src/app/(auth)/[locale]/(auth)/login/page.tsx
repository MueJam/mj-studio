import { notFound, redirect } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildAuthQuery } from "../../../../../modules/auth/auth-validation";

export default async function LegacyLoginRedirectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  redirect(`/${locale}/sign-in${buildAuthQuery(query.next, locale)}`);
}
