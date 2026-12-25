import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getLocaleDirection, isLocale } from "../../../lib/locale";
import "../../../styles/foundation.css";
import { RuntimeStyleGuard } from "../../../components/ui/runtime-style-guard";
import { fontVariables } from "../../../styles/fonts";

export const metadata: Metadata = {
  title: "Design system harness",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default async function DesignSystemHarnessLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <html lang={locale} dir={getLocaleDirection(locale)} className={fontVariables}>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        {children}
      </body>
    </html>
  );
}
