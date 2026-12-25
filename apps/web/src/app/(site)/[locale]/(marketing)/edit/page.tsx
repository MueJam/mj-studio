import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { buildPublicMetadata } from "../../../../../lib/seo";
import { EditPageView } from "../../../../../modules/marketing/pages/edit-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildPublicMetadata({ locale, routeKey: "edit" }) as Metadata;
}

export default async function EditPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <EditPageView locale={locale} />;
}
