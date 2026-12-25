import type { ToolCategory } from "@muejam/sdk";
import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";
import { normalizeSingleQueryParam } from "../../../../../modules/projects/project-id";
import { getToolsCopy } from "../../../../../modules/tools/tools-copy";
import { ToolsHubWorkspace } from "../../../../../modules/tools/tools-hub-workspace";

const VALID_CATEGORIES = new Set<ToolCategory | "all">([
  "all",
  "editor",
  "writing",
  "audio",
  "visual",
  "automation",
]);

export default async function ToolsHubPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const rawCategory = normalizeSingleQueryParam((await searchParams).category);
  const initialCategory =
    rawCategory && VALID_CATEGORIES.has(rawCategory as ToolCategory | "all")
      ? (rawCategory as ToolCategory | "all")
      : "all";
  const copy = getToolsCopy(locale);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="m-0 text-h1 font-bold text-ink">{copy.hubHeading}</h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">{copy.hubLead}</p>
      </div>
      <ToolsHubWorkspace locale={locale} initialCategory={initialCategory} />
    </div>
  );
}
