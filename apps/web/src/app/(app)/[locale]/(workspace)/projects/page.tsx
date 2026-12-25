import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { getProjectsCopy } from "../../../../../modules/projects/projects-copy";
import { ProjectsWorkspace } from "../../../../../modules/projects/projects-workspace";

export default async function ProjectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = getProjectsCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1 font-bold text-ink">{copy.heading}</h1>
        <p className="max-w-2xl text-lead text-ink-muted">{copy.lead}</p>
      </div>
      <ProjectsWorkspace locale={locale} initialSignedIn />
    </div>
  );
}
