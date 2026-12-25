import { notFound } from "next/navigation";
import { getLocaleDirection, isLocale } from "../../../../../lib/locale";
import { DesignSystemHarness } from "./design-system-harness";

export const dynamic = "force-dynamic";
export const dynamicParams = false;

export default async function DesignSystemHarnessPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  if (process.env.MUEJAM_DESIGN_SYSTEM_HARNESS !== "1") notFound();
  return <DesignSystemHarness locale={locale} dir={getLocaleDirection(locale)} />;
}
