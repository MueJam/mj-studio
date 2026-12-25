import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildPublicMetadata } from "../../../../../lib/seo";
import { DocsPageView } from "../../../../../modules/marketing/pages/docs-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildPublicMetadata({ locale, routeKey: "docs" }) as Metadata;
}

export default async function DocsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <DocsPageView locale={locale} />;
}
