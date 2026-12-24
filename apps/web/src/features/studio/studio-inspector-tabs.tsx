import { type KeyboardEvent, useRef } from "react";
import type { StudioInspectorTab } from "../viewport/use-studio-shell";
import { Check } from "./studio-icons";

const TABS: readonly { readonly id: StudioInspectorTab; readonly label: string }[] = [
  { id: "clip", label: "Clip" },
  { id: "canvas", label: "Canvas" },
];

function nextTabIndex(key: string, current: number, count: number): number | null {
  if (key === "ArrowRight") return (current + 1) % count;
  if (key === "ArrowLeft") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

export function InspectorTabs(p: {
  readonly activeTab: StudioInspectorTab;
  readonly onTabChange: (tab: StudioInspectorTab) => void;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const index = TABS.findIndex((tab) => tab.id === p.activeTab);
    const nextIndex = nextTabIndex(event.key, index, TABS.length);
    const next = nextIndex === null ? undefined : TABS[nextIndex];
    if (next === undefined) return;
    event.preventDefault();
    p.onTabChange(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`#inspector-tab-${next.id}`)?.focus();
  };
  return (
    <div
      ref={listRef}
      className="studio-inspector__tabs"
      role="tablist"
      aria-label="Inspector sections"
      onKeyDown={handleKeyDown}
    >
      {TABS.map((tab) => {
        const selected = p.activeTab === tab.id;
        return (
          <button
            key={tab.id}
            id={`inspector-tab-${tab.id}`}
            type="button"
            role="tab"
            className="studio-inspector__tab"
            aria-selected={selected}
            aria-controls={`inspector-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            data-testid={`inspector-tab-${tab.id}`}
            onClick={() => p.onTabChange(tab.id)}
          >
            {selected ? <Check className="studio-inspector__tab-check" /> : null}
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
