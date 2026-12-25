import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { DirectionProvider } from "../../../components/ui/direction";
import { RuntimeStyleGuard } from "../../../components/ui/runtime-style-guard";
import { getDictionary } from "../../../lib/i18n";
import { getLocaleDirection, isLocale, SUPPORTED_LOCALES } from "../../../lib/locale";
import { buildNoIndexMetadata } from "../../../lib/seo";
import {
  buildSignInRedirectPath,
  requireWorkspaceViewer,
} from "../../../modules/account/shell/session-guard";
import { renderAdminGateBody } from "../../../modules/admin/admin-access-states";
import { getAdminCopy } from "../../../modules/admin/admin-copy";
import { AdminHeader } from "../../../modules/admin/admin-header";
import { fontVariables } from "../../../styles/fonts";
import "../../../styles/foundation.css";

export const viewport: Viewport = { width: "device-width", initialScale: 1 };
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
  if (!isLocale(locale)) notFound();
  return buildNoIndexMetadata({ locale, title: getDictionary(locale).seo.adminTitle });
}

export default async function AdminRootLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const dir = getLocaleDirection(locale);
  const copy = getAdminCopy(locale);

  const session = await requireWorkspaceViewer(new Headers(await headers()));
  if (session.status === "unauthenticated") {
    redirect(buildSignInRedirectPath(locale, `/${locale}/admin/payments`));
  }

  return (
    <html lang={locale} dir={dir} className={fontVariables}>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        <DirectionProvider direction={dir}>
          <AdminHeader
            locale={locale}
            copy={copy}
            showSignOut={session.status === "authenticated"}
          />
          <main
            id="admin-main"
            data-surface="admin"
            className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6"
          >
            {renderAdminGateBody(locale, copy, session, children)}
          </main>
        </DirectionProvider>
      </body>
    </html>
  );
}
