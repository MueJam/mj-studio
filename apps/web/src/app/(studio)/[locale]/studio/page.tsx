import { notFound } from "next/navigation";
import { isLocale } from "../../../../lib/locale";
import { StudioRouteClient } from "../../../../modules/studio/route/studio-route-client";

export default async function StudioPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  return <StudioRouteClient locale={locale} projectId={null} />;
}
