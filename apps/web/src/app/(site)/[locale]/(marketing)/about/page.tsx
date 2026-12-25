import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildPublicMetadata } from "../../../../../lib/seo";
import { AboutPageView } from "../../../../../modules/marketing/pages/about-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildPublicMetadata({ locale, routeKey: "about" }) as Metadata;
}

export default async function AboutPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <AboutPageView locale={locale} />;
}
