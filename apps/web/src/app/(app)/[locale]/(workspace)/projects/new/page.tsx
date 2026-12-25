import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../lib/locale";
import { NewProjectWizard } from "../../../../../../modules/projects/new-project-wizard";
import {
  normalizeSingleQueryParam,
  PROJECT_ID_RE,
} from "../../../../../../modules/projects/project-id";
import { getProjectsCopy } from "../../../../../../modules/projects/projects-copy";

export default async function NewProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const query = await searchParams;
  const rawTemplate = normalizeSingleQueryParam(query.template);
  const templateId = rawTemplate && PROJECT_ID_RE.test(rawTemplate) ? rawTemplate : undefined;
  const copy = getProjectsCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.wizardHeading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.wizardLead}</p>
      </div>
      <NewProjectWizard locale={locale} templateId={templateId} />
    </div>
  );
}
