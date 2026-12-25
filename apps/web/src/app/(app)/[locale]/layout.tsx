import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ConsentBanner } from "../../../components/consent/consent-banner";
import { DirectionProvider } from "../../../components/ui/direction";
import { RuntimeStyleGuard } from "../../../components/ui/runtime-style-guard";
import { getDictionary } from "../../../lib/i18n";
import { getLocaleDirection, isLocale, SUPPORTED_LOCALES } from "../../../lib/locale";
import { buildNoIndexMetadata } from "../../../lib/seo";
import { fontVariables } from "../../../styles/fonts";
import "../../../styles/foundation.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";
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
  const safeLocale = isLocale(locale) ? locale : "en";
  return buildNoIndexMetadata({
    locale: safeLocale,
    title: getDictionary(safeLocale).seo.workspaceTitle,
  });
}

export default async function AppRootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dir = getLocaleDirection(locale);

  return (
    <html lang={locale} dir={dir} className={fontVariables}>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        <DirectionProvider direction={dir}>{children}</DirectionProvider>
        <ConsentBanner locale={locale} />
      </body>
    </html>
  );
}
