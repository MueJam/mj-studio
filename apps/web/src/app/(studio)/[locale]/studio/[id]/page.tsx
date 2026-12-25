import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { StudioRouteClient } from "../../../../../modules/studio/route/studio-route-client";
import { isValidStudioRouteId } from "../../../../../modules/studio/runtime-bridge/project-id";

export default async function StudioProjectPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !isValidStudioRouteId(id)) notFound();
  return <StudioRouteClient locale={locale} projectId={id} />;
}
