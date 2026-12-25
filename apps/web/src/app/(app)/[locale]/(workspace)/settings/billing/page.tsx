import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "../../../../../../lib/i18n";
import { buildNoIndexMetadata } from "../../../../../../lib/seo/metadata";
import { BillingOverviewView } from "../../../../../../modules/settings/billing-overview-view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildNoIndexMetadata({ locale, title: getDictionary(locale).workspace.billingTitle });
}

export default async function SettingsBillingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <BillingOverviewView locale={locale} />;
}
