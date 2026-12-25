import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isLocale } from "../../../../../lib/locale";
import { SettingsSubnav } from "../../../../../modules/settings/settings-subnav";

export default async function SettingsLayout({
  children,
  params,
}: {
  readonly children: ReactNode;
  readonly params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return (
    <div className="flex flex-col gap-6">
      <SettingsSubnav locale={locale} />
      {children}
    </div>
  );
}
