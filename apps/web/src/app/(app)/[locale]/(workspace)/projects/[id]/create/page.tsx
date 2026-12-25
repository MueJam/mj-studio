import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../../lib/locale";
import { CreationChatWorkspace } from "../../../../../../../modules/creation/creation-chat-workspace";
import { getCreationCopy } from "../../../../../../../modules/creation/creation-copy";
import { isValidProjectId } from "../../../../../../../modules/projects/project-id";

export default async function ProjectCreationChatPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !isValidProjectId(id)) notFound();
  const copy = getCreationCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.heading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.lead}</p>
      </div>
      <CreationChatWorkspace locale={locale} projectId={id} />
    </div>
  );
}
