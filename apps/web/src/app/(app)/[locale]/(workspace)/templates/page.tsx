import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { getProjectsCopy } from "../../../../../modules/projects/projects-copy";
import { TemplatesWorkspace } from "../../../../../modules/projects/templates-workspace";

export default async function TemplatesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = getProjectsCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.templatesHeading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.templatesLead}</p>
      </div>
      <TemplatesWorkspace locale={locale} />
    </div>
  );
}
