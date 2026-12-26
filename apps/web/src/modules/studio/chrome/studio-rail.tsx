"use client";

import { BookOpen, Code2, FileText, Film, HelpCircle, Keyboard, Moon, Sun } from "lucide-react";
import { BrandMark } from "../../../components/brand";
import { Tooltip } from "../../../components/ui/tooltip";
import type { Locale } from "../../../lib/locale";
import type { StudioBinTab, StudioTheme } from "../../../studio-runtime/stage/types";
import styles from "../../../styles/studio/studio-layout.module.css";
import { useStudioCopy } from "./copy";

export interface StudioRailProps {
  readonly locale: Locale;
  readonly activeTab: StudioBinTab;
  readonly theme: StudioTheme;
  readonly shortcutsOn: boolean;
  readonly onSelectTab: (tab: StudioBinTab) => void;
  readonly onToggleTheme: () => void;
  readonly onToggleShortcuts: () => void;
  readonly onAnnounce: (message: string) => void;
}

const RAIL_TABS: readonly {
  readonly id: StudioBinTab;
  readonly icon: typeof Film;
}[] = [
  { id: "media", icon: Film },
  { id: "transcript", icon: FileText },
  { id: "recipes", icon: BookOpen },
  { id: "code", icon: Code2 },
];

export function StudioRail(p: StudioRailProps) {
  const copy = useStudioCopy();
  const labels: Record<StudioBinTab, string> = {
    media: copy.media.tabMedia,
    transcript: copy.media.tabTranscript,
    recipes: copy.media.tabRecipes,
    code: copy.media.tabCode,
  };
  const themeLabel = p.theme === "dark" ? copy.chrome.themeLight : copy.chrome.themeDark;
  const shortcutsLabel = p.shortcutsOn ? copy.chrome.shortcutsOn : copy.chrome.shortcutsOff;

  return (
    <aside className={styles.rail} aria-label={copy.chrome.railLabel}>
      <div className={styles.railGroup}>
        <a
          href={`/${p.locale}/projects`}
          aria-label={copy.topbar.projects}
          className={`${styles.railBrand} mj-focus-ring`}
        >
          <BrandMark size="sm" />
        </a>
        {RAIL_TABS.map(({ id, icon: Icon }) => {
          const active = p.activeTab === id;
          return (
            <Tooltip key={id} content={labels[id]}>
              <button
                type="button"
                aria-label={labels[id]}
                aria-pressed={active}
                data-testid={`rail-tab-${id}`}
                onClick={() => p.onSelectTab(id)}
                className="mj-focus-ring inline-flex size-10 items-center justify-center rounded-xl border border-transparent text-ink-muted hover:bg-paper-deep hover:text-ink aria-pressed:border-iris aria-pressed:bg-iris-soft aria-pressed:text-iris"
              >
                <Icon aria-hidden="true" className="size-5" />
              </button>
            </Tooltip>
          );
        })}
      </div>

      <div className={styles.railGroup}>
        <Tooltip content={themeLabel}>
          <button
            type="button"
            aria-label={themeLabel}
            data-testid="studio-theme-toggle"
            onClick={p.onToggleTheme}
            className="mj-focus-ring inline-flex size-11 items-center justify-center rounded-xs text-ink-muted hover:bg-paper-deep hover:text-ink"
          >
            {p.theme === "dark" ? (
              <Sun aria-hidden="true" className="size-5" />
            ) : (
              <Moon aria-hidden="true" className="size-5" />
            )}
          </button>
        </Tooltip>
        <Tooltip content={shortcutsLabel}>
          <button
            type="button"
            aria-label={shortcutsLabel}
            aria-pressed={p.shortcutsOn}
            onClick={p.onToggleShortcuts}
            className="mj-focus-ring inline-flex size-11 items-center justify-center rounded-xs text-ink-muted hover:bg-paper-deep hover:text-ink aria-pressed:text-iris"
          >
            <Keyboard aria-hidden="true" className="size-5" />
          </button>
        </Tooltip>
        <Tooltip content={copy.chrome.help}>
          <button
            type="button"
            aria-label={copy.chrome.help}
            onClick={() => p.onAnnounce(copy.chrome.helpBody)}
            className="mj-focus-ring inline-flex size-11 items-center justify-center rounded-xs text-ink-muted hover:bg-paper-deep hover:text-ink"
          >
            <HelpCircle aria-hidden="true" className="size-5" />
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}
