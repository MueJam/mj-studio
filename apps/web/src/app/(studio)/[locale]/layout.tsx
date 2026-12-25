import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getLocaleDirection, isLocale, SUPPORTED_LOCALES } from "../../../lib/locale";
import "../../../styles/foundation.css";

export const metadata: Metadata = {
  title: "Muejam Studio",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";
export const dynamicParams = false;

export function generateStaticParams() {
  return SUPPORTED_LOCALES.map((locale) => ({ locale }));
}

export default async function StudioRootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <html lang={locale} dir={getLocaleDirection(locale)}>
      <body className="min-h-dvh bg-[#f6f0e6] text-[#1b1714] antialiased">{children}</body>
    </html>
  );
}
