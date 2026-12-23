import { Button, Panel, PanelBody, PanelHeader } from "@muejam/ui";
import { type KeyboardEvent, useRef } from "react";
import { formatSmpteTimecode } from "../timeline/time-format";
import type { StudioBinTab, StudioMediaBinItem } from "./types";

export interface MediaBinPanelProps {
  readonly activeTab: StudioBinTab;
  readonly items: readonly StudioMediaBinItem[];
  readonly selectedClipId: string | null;
  readonly fpsNum: number;
  readonly fpsDen: number;
  readonly onTabChange: (tab: StudioBinTab) => void;
  readonly onSelectClip: (clipId: string) => void;
}

const BIN_TABS: readonly { readonly id: StudioBinTab; readonly label: string }[] = [
  { id: "media", label: "Media" },
  { id: "transcript", label: "Transcript" },
  { id: "recipes", label: "Recipes" },
];

function nextBinTabIndex(key: string, currentIdx: number, count: number): number | null {
  if (key === "ArrowRight") return (currentIdx + 1) % count;
  if (key === "ArrowLeft") return (currentIdx - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Left Media / Transcript / Recipes Bin (`<= 125` LOC) with WAI-ARIA tablist navigation. */
export function MediaBinPanel({
  activeTab,
  items,
  selectedClipId,
  fpsNum,
  fpsDen,
  onTabChange,
  onSelectClip,
}: MediaBinPanelProps) {
  const tabListRef = useRef<HTMLDivElement | null>(null);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const idx = BIN_TABS.findIndex((t) => t.id === activeTab);
    const nextIdx = nextBinTabIndex(event.key, idx, BIN_TABS.length);
    const nextTab = nextIdx === null ? undefined : BIN_TABS[nextIdx];
    if (nextTab === undefined) return;
    event.preventDefault();
    onTabChange(nextTab.id);
    tabListRef.current?.querySelector<HTMLButtonElement>(`#bin-tab-${nextTab.id}`)?.focus();
  };

  return (
    <Panel ariaLabel="Media bin" className="mj-area-bin">
      <PanelHeader title="Bin" />
      <PanelBody>
        <div
          ref={tabListRef}
          role="tablist"
          aria-label="Bin sections"
          className="mj-segmented"
          onKeyDown={handleTabKeyDown}
        >
          {BIN_TABS.map((tab) => (
            <Button
              key={tab.id}
              id={`bin-tab-${tab.id}`}
              role="tab"
              tabIndex={activeTab === tab.id ? 0 : -1}
              data-testid={`bin-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls={activeTab === tab.id ? `bin-panel-${tab.id}` : undefined}
              onClick={() => onTabChange(tab.id)}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div id={`bin-panel-${activeTab}`} role="tabpanel" aria-labelledby={`bin-tab-${activeTab}`}>
          {activeTab === "media" ? (
            <ul className="mj-bin-list" aria-label="Project media items">
              {items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="mj-bin-item"
                    aria-pressed={selectedClipId === item.id}
                    onClick={() => onSelectClip(item.id)}
                  >
                    <strong>{item.title}</strong>
                    <span className="mj-mono">
                      {`${item.kind} · ${formatSmpteTimecode(item.durationFlicks, fpsNum, fpsDen)}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mj-mono">
              {activeTab === "transcript"
                ? "Transcript rough-cut arrives in T-031."
                : "JSON Recipes arrive in T-031."}
            </p>
          )}
        </div>
      </PanelBody>
    </Panel>
  );
}
