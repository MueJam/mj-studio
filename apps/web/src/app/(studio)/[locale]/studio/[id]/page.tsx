import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { fetchEdgeViewer } from "../../../../../lib/http";
import { isLocale } from "../../../../../lib/locale";
import { StudioRouteClient } from "../../../../../modules/studio/route/studio-route-client";
import {
  classifyProjectId,
  isValidStudioRouteId,
} from "../../../../../modules/studio/runtime-bridge/project-id";

export default async function StudioProjectPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !isValidStudioRouteId(id)) notFound();
  if (classifyProjectId(id) === "cloud") {
    const viewer = await fetchEdgeViewer(new Headers(await headers()));
    if (viewer === null) {
      redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/${locale}/studio/${id}`)}`);
    }
  }
  return <StudioRouteClient locale={locale} projectId={id} />;
}
