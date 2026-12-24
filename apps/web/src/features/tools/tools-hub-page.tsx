import { TOOLS_REGISTRY, type ToolCategory, type ToolDescriptor } from "@muejam/sdk";
import { Badge, Card, CardHeader, EmptyState, PageHeader, TextInput } from "@muejam/ui";
import { useMemo, useState } from "react";
import { useLocale } from "../i18n";
import { GlobalToolsRail } from "./global-tools-rail";
import { filterTools } from "./tools-api";
import "./tools.css";

const CATEGORIES: ReadonlyArray<{
  readonly id: ToolCategory | "all";
  readonly labelEn: string;
  readonly labelAr: string;
}> = [
  { id: "all", labelEn: "All", labelAr: "الكل" },
  { id: "editor", labelEn: "Editor", labelAr: "المحرر" },
  { id: "writing", labelEn: "Writing", labelAr: "الكتابة" },
  { id: "audio", labelEn: "Audio", labelAr: "الصوت" },
  { id: "visual", labelEn: "Visual", labelAr: "البصريات" },
  { id: "automation", labelEn: "Automation", labelAr: "الأتمتة" },
];

function formatCreditBadge(credits: number, isAr: boolean): string {
  if (credits > 0) return `${credits} ${isAr ? "رصيد" : "cr"}`;
  return isAr ? "مجاني" : "Free";
}

function getLaunchLabel(isStudio: boolean, isAr: boolean): string {
  if (isStudio) return isAr ? "فتح الاستوديو" : "Open Studio";
  return isAr ? "فتح الأداة" : "Launch tool";
}

function ToolCard({ tool, isAr }: { readonly tool: ToolDescriptor; readonly isAr: boolean }) {
  const isStudio = tool.id === "video-studio";
  return (
    <Card>
      <CardHeader
        title={isAr ? tool.labelAr : tool.labelEn}
        description={isAr ? tool.descriptionAr : tool.descriptionEn}
        action={<Badge>{formatCreditBadge(tool.estimatedCredits, isAr)}</Badge>}
      />
      <div className="mjs-app__row">
        <Badge>{tool.category}</Badge>
        <a
          className="btn btn--primary btn--sm"
          href={tool.routePath}
          data-hard-nav={isStudio ? "studio" : undefined}
        >
          {getLaunchLabel(isStudio, isAr)}
        </a>
      </div>
    </Card>
  );
}

export function ToolsHubPage() {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const [category, setCategory] = useState<ToolCategory | "all">("all");
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterTools(TOOLS_REGISTRY, category, query), [category, query]);
  const copy = (en: string, ar: string) => (isAr ? ar : en);

  return (
    <div className="tools-layout" data-testid="tools-hub">
      <GlobalToolsRail activePath="/tools" />
      <section className="tools-main">
        <PageHeader
          eyebrow={copy("AI Tools Hub", "الأدوات الذكية")}
          title={copy("11 studio-ready tools", "11 أداة إنتاج متكاملة")}
          description={copy(
            "Generate scripts, voiceovers, visuals, and captions, then send them straight into Studio.",
            "أنشئ السكربت والتعليق الصوتي والصور والمشاهد ثم أضفها مباشرة إلى مشروعك داخل الاستوديو.",
          )}
        />
        <search className="tools-filters">
          <TextInput
            aria-label={copy("Search tools", "ابحث في الأدوات")}
            placeholder={copy("Search tools...", "ابحث عن أداة...")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div
            className="mjs-app__row"
            role="tablist"
            aria-label={copy("Tool categories", "تصنيف الأدوات")}
          >
            {CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={category === item.id}
                className={
                  category === item.id ? "btn btn--primary btn--sm" : "btn btn--secondary btn--sm"
                }
                onClick={() => setCategory(item.id)}
              >
                {copy(item.labelEn, item.labelAr)}
              </button>
            ))}
          </div>
        </search>
        {filtered.length === 0 ? (
          <EmptyState
            title={copy("No matching tools", "لا توجد أدوات مطابقة")}
            body={copy(
              "Try another search query or category.",
              "جرّب كلمة بحث أخرى أو اختر تصنيفاً مختلفاً.",
            )}
          />
        ) : (
          <div className="tools-grid">
            {filtered.map((tool) => (
              <ToolCard key={tool.id} tool={tool} isAr={isAr} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default ToolsHubPage;
