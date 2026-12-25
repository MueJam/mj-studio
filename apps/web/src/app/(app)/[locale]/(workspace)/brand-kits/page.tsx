import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "../../../../../lib/i18n";
import { buildNoIndexMetadata } from "../../../../../lib/seo/metadata";
import { BrandKitsWorkspace } from "../../../../../modules/brand-kits/brand-kits-workspace";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildNoIndexMetadata({ locale, title: getDictionary(locale).workspace.brandKitsTitle });
}

export default async function BrandKitsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <BrandKitsWorkspace locale={locale} />;
}
