import { ResetIcon } from "../site/components/interactive/demo-icons";
import { STUDIO_COPY } from "../site/data/studio";
import { KeyboardIcon } from "./studio-icons";

export interface SiteStudioBarProps {
  readonly shortcutsOn: boolean;
  readonly theme: "dark" | "light";
  readonly projectTitle?: string;
  readonly projectNote?: string;
  readonly onToggleShortcuts: () => void;
  readonly onToggleTheme: () => void;
  readonly onNavigateBilling?: () => void;
}

export function SiteStudioBar({
  shortcutsOn,
  theme,
  projectTitle,
  projectNote,
  onToggleShortcuts,
  onToggleTheme,
  onNavigateBilling,
}: SiteStudioBarProps) {
  const copy = STUDIO_COPY;
  return (
    <header className="studio__bar">
      <div className="studio__bar-inner">
        <div className="studio__brand">
          <img className="studio__mark" src="/favicon.svg" alt="" width={28} height={28} />
          <span className="studio__brand-name" translate="no">
            {copy.brandName}
          </span>
          <span className="studio__preview-badge">{copy.previewBadge}</span>
        </div>

        <div className="studio__project">
          <h1 className="studio__h1" translate="no">
            {projectTitle ?? copy.projectName}
          </h1>
          <span className="studio__project-note">{projectNote ?? copy.projectNote}</span>
        </div>

        <div className="studio__bar-actions">
          <button
            type="button"
            className="studio__bar-btn studio__bar-btn--shortcuts"
            aria-pressed={shortcutsOn}
            aria-label={copy.shortcuts.toggle}
            title={shortcutsOn ? copy.shortcuts.hintOn : copy.shortcuts.hintOff}
            onClick={onToggleShortcuts}
          >
            <KeyboardIcon size={16} />
            <span>{copy.shortcuts.toggle}</span>
          </button>
          <button
            type="button"
            className="studio__bar-btn"
            data-testid="theme-toggle"
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            onClick={onToggleTheme}
          >
            <span>{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
          {onNavigateBilling !== undefined && (
            <button
              type="button"
              className="studio__bar-btn"
              data-testid="go-billing"
              onClick={onNavigateBilling}
            >
              <span>Account</span>
            </button>
          )}
          <span className="studio__status">
            <span className="studio__status-dot" aria-hidden="true" />
            {copy.statusBadge.raw}
          </span>
          <a className="studio__bar-btn" href="/" aria-label="Back to the site">
            <ResetIcon size={15} />
            <span>Home</span>
          </a>
          <a className="studio__cta" href={copy.exportHref}>
            {copy.exportCta}
          </a>
        </div>
      </div>
    </header>
  );
}
