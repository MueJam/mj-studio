import type { ReactNode } from "react";
import type { StudioBinTab } from "../viewport/types";
import { User } from "./studio-icons";

export function RailItemContent(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      {props.children}
      <span>{props.label}</span>
    </>
  );
}

export function RailAccountButton(p: { readonly onNavigateBilling?: () => void }) {
  if (p.onNavigateBilling === undefined) {
    return (
      <span className="studio-rail__account" aria-hidden="true">
        <User />
      </span>
    );
  }
  return (
    <button
      type="button"
      className="studio-rail__account"
      aria-label="Account and billing"
      title="Account and billing"
      data-testid="go-billing"
      onClick={p.onNavigateBilling}
    >
      <User />
    </button>
  );
}

export function RailNavButton(p: {
  readonly tab: StudioBinTab;
  readonly label: string;
  readonly activeTab: StudioBinTab;
  readonly testId?: string;
  readonly onSelectTab: (tab: StudioBinTab) => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="studio-rail__item"
      aria-pressed={p.activeTab === p.tab}
      data-active={p.activeTab === p.tab ? "true" : "false"}
      {...(p.testId !== undefined ? { "data-testid": p.testId } : {})}
      onClick={() => p.onSelectTab(p.tab)}
    >
      <RailItemContent label={p.label}>{p.children}</RailItemContent>
    </button>
  );
}
