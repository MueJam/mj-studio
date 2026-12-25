import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../lib/locale";
import { buildPublicMetadata } from "../../../../lib/seo";
import { OG_ASSETS } from "../../../../modules/marketing/art";
import { FILM_ASSETS, HeroFilmPlayer } from "../../../../modules/marketing/film";
import { HomePageView } from "../../../../modules/marketing/pages/home-page";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildPublicMetadata({
    locale,
    routeKey: "home",
    ogImage: locale === "ar" ? OG_ASSETS.homeAr.src : OG_ASSETS.home.src,
  }) as Metadata;
}

export default async function SiteHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <HomePageView
      locale={locale}
      filmSlot={<HeroFilmPlayer locale={locale} assets={FILM_ASSETS} />}
    />
  );
}
