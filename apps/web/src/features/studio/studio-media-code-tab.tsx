import type { ComponentDefinition } from "@muejam/sdk";
import { lazy, Suspense } from "react";
import type { TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";

const LazyCodeModePanel = lazy(async () => {
  const mod = await import("./code-mode-panel");
  return { default: mod.CodeModePanel };
});

export interface StudioCodeTabConfig {
  readonly projectId: string;
  readonly revision: number;
  readonly components: readonly ComponentDefinition[];
  readonly selectedClipIds: readonly string[];
  readonly getPlayheadFlicks: () => number;
  readonly onSaveComponents: (components: readonly ComponentDefinition[]) => Promise<boolean>;
}

export function StudioMediaCodeTab(p: {
  readonly codeMode: StudioCodeTabConfig | undefined;
  readonly model: TimelineViewModel | undefined;
  readonly items: readonly StudioMediaBinItem[];
  readonly onAnnounce: (message: string) => void;
}) {
  if (p.codeMode === undefined || p.model === undefined) {
    return <p className="studio-bin-empty">Code Mode is unavailable for this project.</p>;
  }
  return (
    <Suspense fallback={<p className="studio-bin-empty">Loading Code Mode…</p>}>
      <LazyCodeModePanel
        projectId={p.codeMode.projectId}
        revision={p.codeMode.revision}
        model={p.model}
        binItems={p.items}
        components={p.codeMode.components}
        selectedClipIds={p.codeMode.selectedClipIds}
        getPlayheadFlicks={p.codeMode.getPlayheadFlicks}
        onSaveComponents={p.codeMode.onSaveComponents}
        onAnnounce={p.onAnnounce}
      />
    </Suspense>
  );
}
