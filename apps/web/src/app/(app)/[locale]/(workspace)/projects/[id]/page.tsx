import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../lib/locale";
import { ProjectDetailView } from "../../../../../../modules/projects/project-detail-view";
import { isValidProjectId } from "../../../../../../modules/projects/project-id";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !isValidProjectId(id)) notFound();

  return <ProjectDetailView locale={locale} projectId={id} />;
}
