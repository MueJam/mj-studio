import { useCallback, useRef, useState } from "react";
import type { StudioBinTab, StudioTheme } from "../viewport/types";
import { useStudioCopy } from "./studio-copy";
import {
  BookOpen,
  FileText,
  Folder,
  HelpCircle,
  Home,
  Library,
  Settings,
  Sparkles,
} from "./studio-icons";
import { useDismissPopover } from "./studio-popover";
import { RailAccountButton, RailItemContent, RailNavButton } from "./studio-rail-controls";
import { RailHelpPopover, RailSettingsPopover } from "./studio-rail-popovers";

export interface StudioRailProps {
  readonly activeTab: StudioBinTab;
  readonly projectMenuOpen: boolean;
  readonly shortcutsOn: boolean;
  readonly theme: StudioTheme;
  readonly onSelectTab: (tab: StudioBinTab) => void;
  readonly onOpenProjects: () => void;
  readonly onToggleShortcuts: () => void;
  readonly onToggleTheme: () => void;
  readonly onNavigateBilling?: () => void;
}

type RailPopover = "settings" | "help" | null;

export function StudioRail(p: StudioRailProps) {
  const copy = useStudioCopy();
  const [popover, setPopover] = useState<RailPopover>(null);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setPopover(null), []);
  useDismissPopover(anchorRef, popover !== null, close);
  const togglePopover = (next: Exclude<RailPopover, null>): void => {
    setPopover((prev) => (prev === next ? null : next));
  };

  return (
    <aside className="studio-rail" aria-label="Workspace navigation">
      <a className="studio-rail__brand" href="/" aria-label="Muejam Studio home">
        <span aria-hidden="true">M</span>
        <span className="visually-hidden">Muejam Studio home</span>
      </a>

      <nav className="studio-rail__nav" aria-label="Studio sections">
        <a className="studio-rail__item" href={`/${copy.locale}`} aria-label={copy.home}>
          <RailItemContent label={copy.home}>
            <Home />
          </RailItemContent>
        </a>
        <button
          type="button"
          className="studio-rail__item"
          aria-haspopup="dialog"
          aria-expanded={p.projectMenuOpen}
          data-active={p.projectMenuOpen ? "true" : "false"}
          data-testid="rail-projects"
          onClick={p.onOpenProjects}
        >
          <RailItemContent label={copy.projects}>
            <Folder />
          </RailItemContent>
        </button>
        <RailNavButton
          tab="media"
          label={copy.media}
          activeTab={p.activeTab}
          onSelectTab={p.onSelectTab}
        >
          <Library />
        </RailNavButton>
        <RailNavButton
          tab="transcript"
          label={copy.transcript}
          activeTab={p.activeTab}
          testId="rail-transcript"
          onSelectTab={p.onSelectTab}
        >
          <FileText />
        </RailNavButton>
        <RailNavButton
          tab="recipes"
          label={copy.recipes}
          activeTab={p.activeTab}
          onSelectTab={p.onSelectTab}
        >
          <BookOpen />
        </RailNavButton>
        <RailNavButton
          tab="code"
          label={copy.ai}
          activeTab={p.activeTab}
          testId="rail-ai"
          onSelectTab={p.onSelectTab}
        >
          <Sparkles />
        </RailNavButton>
      </nav>

      <div className="studio-rail__bottom" ref={anchorRef}>
        <button
          type="button"
          className="studio-rail__item"
          aria-haspopup="dialog"
          aria-expanded={popover === "settings"}
          data-active={popover === "settings" ? "true" : "false"}
          data-testid="rail-settings"
          onClick={() => togglePopover("settings")}
        >
          <RailItemContent label={copy.settings}>
            <Settings />
          </RailItemContent>
        </button>
        <button
          type="button"
          className="studio-rail__item"
          aria-haspopup="dialog"
          aria-expanded={popover === "help"}
          data-active={popover === "help" ? "true" : "false"}
          data-testid="rail-help"
          onClick={() => togglePopover("help")}
        >
          <RailItemContent label={copy.help}>
            <HelpCircle />
          </RailItemContent>
        </button>
        <RailAccountButton
          {...(p.onNavigateBilling !== undefined ? { onNavigateBilling: p.onNavigateBilling } : {})}
        />
        {popover === "settings" ? (
          <RailSettingsPopover
            theme={p.theme}
            shortcutsOn={p.shortcutsOn}
            onToggleTheme={p.onToggleTheme}
            onToggleShortcuts={p.onToggleShortcuts}
          />
        ) : null}
        {popover === "help" ? <RailHelpPopover /> : null}
      </div>
    </aside>
  );
}
