import { notFound } from "next/navigation";
import { isLocale } from "../../../../../../../lib/locale";
import { CreationChatWorkspace } from "../../../../../../../modules/creation/creation-chat-workspace";
import { isValidProjectId } from "../../../../../../../modules/projects/project-id";

export default async function ProjectCreationChatPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  if (!isLocale(locale) || !isValidProjectId(id)) notFound();

  return <CreationChatWorkspace locale={locale} projectId={id} />;
}
