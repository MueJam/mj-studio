import type { ReactNode, RefObject } from "react";
import type { StudioTheme } from "../viewport/types";
import type { StudioDrawer } from "../viewport/use-studio-shell";
import { useStudioCopy } from "./studio-copy";
import { StudioExportMenu } from "./studio-export-menu";
import { Download, Moon, PanelLeft, Share2, SlidersHorizontal, Sun } from "./studio-icons";

export interface StudioTopbarRightProps {
  readonly theme: StudioTheme;
  readonly drawer: StudioDrawer;
  readonly exportOpen: boolean;
  readonly exportRef: RefObject<HTMLDivElement | null>;
  readonly onOpenDrawer: (drawer: Exclude<StudioDrawer, null>) => void;
  readonly onCloseDrawer: () => void;
  readonly onToggleTheme: () => void;
  readonly onCopyProject: () => void;
  readonly onDownloadProject: () => void;
  readonly onToggleExport: () => void;
  readonly onCloseExport: () => void;
}

function PanelToggle(p: {
  readonly label: string;
  readonly testId: string;
  readonly active: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="studio-icon-btn studio-topbar__panel-toggle"
      aria-label={p.label}
      aria-pressed={p.active}
      data-testid={p.testId}
      onClick={p.onToggle}
    >
      {p.children}
    </button>
  );
}

export function StudioTopbarRight(p: StudioTopbarRightProps) {
  const copy = useStudioCopy();
  const themeLabel = p.theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  return (
    <div className="studio-topbar__right">
      <PanelToggle
        label="Open library panel"
        testId="toggle-library"
        active={p.drawer === "library"}
        onToggle={() => (p.drawer === "library" ? p.onCloseDrawer() : p.onOpenDrawer("library"))}
      >
        <PanelLeft />
      </PanelToggle>
      <PanelToggle
        label="Open inspector panel"
        testId="toggle-inspector"
        active={p.drawer === "inspector"}
        onToggle={() =>
          p.drawer === "inspector" ? p.onCloseDrawer() : p.onOpenDrawer("inspector")
        }
      >
        <SlidersHorizontal />
      </PanelToggle>
      <button
        type="button"
        className="studio-icon-btn studio-topbar__share"
        aria-label="Copy project JSON"
        title="Copy project JSON"
        data-testid="share-project"
        onClick={p.onCopyProject}
      >
        <Share2 />
      </button>
      <button
        type="button"
        className="studio-icon-btn"
        data-testid="theme-toggle"
        aria-label={themeLabel}
        title={themeLabel}
        onClick={p.onToggleTheme}
      >
        {p.theme === "dark" ? <Sun /> : <Moon />}
      </button>
      <div className="studio-export" ref={p.exportRef}>
        <button
          type="button"
          className="studio-export__cta"
          aria-haspopup="menu"
          aria-expanded={p.exportOpen}
          data-testid="export-menu-trigger"
          onClick={p.onToggleExport}
        >
          <Download />
          <span>{copy.exportCta}</span>
        </button>
        {p.exportOpen ? (
          <StudioExportMenu
            onDownloadProject={() => {
              p.onCloseExport();
              p.onDownloadProject();
            }}
            onCopyProject={() => {
              p.onCloseExport();
              p.onCopyProject();
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
