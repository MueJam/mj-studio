"use client";

import { Pause, Play } from "lucide-react";
import type { Locale } from "../../../lib/locale";
import { FILM_CHAPTERS, FILM_TOTAL_SEC, getFilmCopy } from "./hero-film-model";

export interface HeroFilmControlsProps {
  readonly locale: Locale;
  readonly playing: boolean;
  readonly disabled?: boolean;
  readonly describedBy?: string;
  readonly elapsedSec: number;
  readonly activeIndex: number;
  readonly onTogglePlay: () => void;
  readonly onSelectChapter: (index: number) => void;
}

export function HeroFilmControls({
  locale,
  playing,
  disabled = false,
  describedBy,
  elapsedSec,
  activeIndex,
  onTogglePlay,
  onSelectChapter,
}: HeroFilmControlsProps) {
  const copy = getFilmCopy(locale);

  return (
    <div className="flex flex-col gap-2">
      <progress
        value={elapsedSec}
        max={FILM_TOTAL_SEC}
        aria-label={copy.progressLabel}
        data-testid="hero-film-progress"
        className="mj-progress h-2 w-full overflow-hidden border border-border bg-paper-deep"
      />
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          data-testid="hero-film-toggle"
          disabled={disabled}
          aria-describedby={describedBy}
          aria-label={playing ? copy.pauseLabel : copy.playLabel}
          onClick={onTogglePlay}
          className="mj-focus-ring inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center border-2 border-border bg-iris text-on-iris hover:bg-iris-pressed disabled:cursor-not-allowed disabled:border-border-subtle disabled:bg-paper-deep disabled:text-ink-muted"
        >
          {playing ? (
            <Pause aria-hidden="true" className="size-4" />
          ) : (
            <Play aria-hidden="true" className="size-4" />
          )}
        </button>
        {FILM_CHAPTERS.map((chapter, idx) => {
          const active = idx === activeIndex;
          return (
            <button
              key={chapter.id}
              type="button"
              data-testid={`hero-film-chapter-${chapter.id}`}
              aria-pressed={active}
              onClick={() => onSelectChapter(idx)}
              className={`mj-focus-ring inline-flex min-h-11 flex-1 items-center justify-center whitespace-nowrap border-2 px-2 text-label font-semibold ${
                active
                  ? "border-border bg-ink text-paper"
                  : "border-border-subtle bg-paper text-ink hover:bg-paper-deep"
              }`}
            >
              {chapter.label[locale]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
