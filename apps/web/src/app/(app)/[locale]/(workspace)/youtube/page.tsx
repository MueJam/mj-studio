import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/i18n";
import { buildNoIndexMetadata } from "../../../../../lib/seo/metadata";
import { getYoutubeCopy } from "../../../../../modules/youtube/youtube-copy";
import { YoutubeWorkspace } from "../../../../../modules/youtube/youtube-workspace";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildNoIndexMetadata({ locale, title: getYoutubeCopy(locale).title });
}

export default async function YoutubePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <YoutubeWorkspace locale={locale} />;
}
