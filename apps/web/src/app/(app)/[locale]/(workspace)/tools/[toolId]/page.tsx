import { getToolById } from "@muejam/sdk";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "../../../../../../components/ui";
import { isLocale } from "../../../../../../lib/locale";
import { TOOL_STATUS_BY_ID } from "../../../../../../modules/tools/tool-schemas";
import { ToolWorkspaceLoader } from "../../../../../../modules/tools/tool-workspace-loader";
import { getToolsCopy } from "../../../../../../modules/tools/tools-copy";

export default async function ToolWorkspacePage({
  params,
}: {
  params: Promise<{ locale: string; toolId: string }>;
}) {
  const { locale, toolId } = await params;
  if (!isLocale(locale)) notFound();
  const tool = getToolById(toolId);
  if (!tool) notFound();
  const copy = getToolsCopy(locale);
  const availability = TOOL_STATUS_BY_ID[tool.id];

  return (
    <div className="flex flex-col gap-6" data-testid={`tool-workspace-${tool.id}`}>
      <Link
        href={`/${locale}/tools`}
        className="mj-focus-ring inline-flex min-h-11 w-fit items-center gap-2 text-small font-semibold text-ink-muted no-underline hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {copy.backToTools}
      </Link>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={availability === "live" ? "success" : "warning"}>
            {availability === "live" ? copy.liveBadge : copy.betaBadge}
          </Badge>
          <Badge tone="info">{copy.categoryLabels[tool.category]}</Badge>
        </div>
        <h1 className="m-0 text-h1 font-bold text-ink">
          {locale === "ar" ? tool.labelAr : tool.labelEn}
        </h1>
        <p className="m-0 max-w-2xl text-lead text-ink-muted">
          {locale === "ar" ? tool.descriptionAr : tool.descriptionEn}
        </p>
      </div>
      <ToolWorkspaceLoader tool={tool} locale={locale} />
    </div>
  );
}
