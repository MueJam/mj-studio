import { notFound, redirect } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { normalizeSingleQueryParam } from "../../../../../modules/projects/project-id";
import { getProjectsCopy } from "../../../../../modules/projects/projects-copy";
import { ProjectsWorkspace } from "../../../../../modules/projects/projects-workspace";

export default async function ProjectsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  if (normalizeSingleQueryParam(query.new) === "true") {
    redirect(`/${locale}/projects/new`);
  }
  if (normalizeSingleQueryParam(query.tab) === "templates") {
    redirect(`/${locale}/templates`);
  }
  const copy = getProjectsCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.heading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.lead}</p>
      </div>
      <ProjectsWorkspace locale={locale} initialSignedIn />
    </div>
  );
}
