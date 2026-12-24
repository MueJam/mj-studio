import { TOOLS_REGISTRY, type ToolDescriptor } from "@muejam/sdk";
import { useLocale } from "../i18n";

export interface GlobalToolsRailProps {
  readonly activeToolId?: string;
  readonly activePath?: string;
}

function RailItem({
  tool,
  isAr,
  isCurrent,
}: {
  readonly tool: ToolDescriptor;
  readonly isAr: boolean;
  readonly isCurrent: boolean;
}) {
  const isStudio = tool.id === "video-studio";
  const cost = tool.estimatedCredits > 0 ? `${tool.estimatedCredits}c` : isAr ? "مباشر" : "live";
  return (
    <a
      href={tool.routePath}
      className="tools-rail__link"
      aria-current={isCurrent ? "page" : undefined}
      data-tool-link={tool.id}
      data-hard-nav={isStudio ? "studio" : undefined}
    >
      <span>{isAr ? tool.labelAr : tool.labelEn}</span>
      <span className="tools-rail__cost">{cost}</span>
    </a>
  );
}

export function GlobalToolsRail({ activeToolId, activePath }: GlobalToolsRailProps) {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const isHub = activeToolId === undefined && activePath === "/tools";

  return (
    <aside className="tools-rail" aria-label={isAr ? "أدوات الذكاء الاصطناعي" : "AI Tools"}>
      <p className="tools-rail__heading">{isAr ? "مركز الأدوات" : "Tools Hub"}</p>
      <a
        href="/tools"
        className="tools-rail__link"
        aria-current={isHub ? "page" : undefined}
        data-tool-link="hub"
      >
        <span>{isAr ? "كل الأدوات" : "All Tools"}</span>
        <span className="tools-rail__cost">{TOOLS_REGISTRY.length}</span>
      </a>
      {TOOLS_REGISTRY.map((tool) => (
        <RailItem
          key={tool.id}
          tool={tool}
          isAr={isAr}
          isCurrent={activeToolId === tool.id || activePath === tool.routePath}
        />
      ))}
    </aside>
  );
}

export default GlobalToolsRail;
