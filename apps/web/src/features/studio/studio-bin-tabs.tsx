import { type KeyboardEvent, useRef } from "react";
import type { StudioBinTab } from "../viewport/types";
import { useStudioCopy } from "./studio-copy";

function nextTabIndex(key: string, current: number, count: number): number | null {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export interface StudioBinTabsProps {
  readonly activeTab: StudioBinTab;
  readonly onTabChange: (tab: StudioBinTab) => void;
}

export default function StudioBinTabs({ activeTab, onTabChange }: StudioBinTabsProps) {
  const copy = useStudioCopy();
  const tabListRef = useRef<HTMLDivElement | null>(null);
  const binTabs: readonly { readonly id: StudioBinTab; readonly label: string }[] = [
    { id: "media", label: copy.media },
    { id: "transcript", label: copy.transcript },
    { id: "recipes", label: copy.recipes },
    { id: "code", label: copy.code },
  ];
  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const idx = binTabs.findIndex((tab) => tab.id === activeTab);
    const nextIdx = nextTabIndex(event.key, idx, binTabs.length);
    const nextTab = nextIdx === null ? undefined : binTabs[nextIdx];
    if (nextTab === undefined) return;
    event.preventDefault();
    onTabChange(nextTab.id);
    tabListRef.current?.querySelector<HTMLButtonElement>(`#bin-tab-${nextTab.id}`)?.focus();
  };
  return (
    <div
      ref={tabListRef}
      role="tablist"
      aria-label="Bin sections"
      className="studio-bin-tabs"
      onKeyDown={handleTabKeyDown}
    >
      {binTabs.map((tab) => (
        <button
          key={tab.id}
          id={`bin-tab-${tab.id}`}
          type="button"
          role="tab"
          className="studio-bin-tab"
          tabIndex={activeTab === tab.id ? 0 : -1}
          data-testid={`bin-tab-${tab.id}`}
          aria-selected={activeTab === tab.id}
          aria-controls={`bin-panel-${tab.id}`}
          onClick={() => onTabChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
