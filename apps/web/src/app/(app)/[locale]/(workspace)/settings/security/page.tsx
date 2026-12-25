import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, isLocale } from "../../../../../../lib/i18n";
import { buildNoIndexMetadata } from "../../../../../../lib/seo/metadata";
import { SecuritySettingsView } from "../../../../../../modules/settings/security-settings-view";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildNoIndexMetadata({
    locale,
    title: getDictionary(locale).workspace.settingsSecurityTitle,
  });
}

export default async function SettingsSecurityPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <SecuritySettingsView locale={locale} />;
}
