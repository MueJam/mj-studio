import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDictionary } from "../../../lib/i18n";
import { getLocaleDirection, isLocale, SUPPORTED_LOCALES } from "../../../lib/locale";
import { buildSiteLayoutMetadata } from "../../../lib/seo";
import "../../../styles/foundation.css";
import { ConsentBannerSlot } from "../../../components/consent/consent-banner-slot";
import { RuntimeStyleGuard } from "../../../components/ui/runtime-style-guard";
import { SiteFooter } from "../../../modules/marketing/sections/site-footer";
import { SiteHeader } from "../../../modules/marketing/sections/site-header";
import { fontVariables } from "../../../styles/fonts";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const dynamicParams = false;

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return {};
  return buildSiteLayoutMetadata(locale) as Metadata;
}

export default async function SiteRootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dict = getDictionary(locale);

  return (
    <html lang={locale} dir={getLocaleDirection(locale)} className={fontVariables}>
      <body className="flex min-h-dvh flex-col bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        <a
          href="#main-content"
          className="mj-sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:border-2 focus:border-border focus:bg-iris focus:px-4 focus:py-2 focus:text-base focus:font-semibold focus:text-on-iris"
        >
          {dict.common.skipToContent}
        </a>
        <SiteHeader locale={locale} />
        <main id="main-content" data-surface="site" className="min-h-dvh flex-1">
          {children}
        </main>
        <SiteFooter locale={locale} />
        <ConsentBannerSlot locale={locale} />
      </body>
    </html>
  );
}
