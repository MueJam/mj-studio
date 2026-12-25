import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildNoIndexMetadata } from "../../../../../lib/seo";
import { getAdminCopy } from "../../../../../modules/admin/admin-copy";
import { AdminPaymentsWorkspace } from "../../../../../modules/admin/admin-payments-workspace";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return buildNoIndexMetadata({ locale, title: getAdminCopy(locale).title });
}

export default async function AdminPaymentsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <AdminPaymentsWorkspace locale={locale} />;
}
