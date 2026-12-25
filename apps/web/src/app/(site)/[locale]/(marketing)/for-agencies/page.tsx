import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildPublicMetadata } from "../../../../../lib/seo";
import { AgenciesPageView } from "../../../../../modules/marketing/pages/agencies-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildPublicMetadata({ locale, routeKey: "agencies" }) as Metadata;
}

export default async function ForAgenciesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <AgenciesPageView locale={locale} />;
}
