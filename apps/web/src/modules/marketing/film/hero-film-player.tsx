"use client";

import { useEffect, useRef, useState } from "react";
import { type Locale, localizePath } from "../../../lib/locale";
import { type ArtAssetEntry, ArtPicture } from "../art/art-picture";
import { HeroFilmControls } from "./hero-film-controls";
import {
  advanceFilmSec,
  chapterAtIndex,
  chapterIndexAtSec,
  FILM_CHAPTERS,
  FILM_TICK_MS,
  type FilmChapterId,
  getFilmCopy,
} from "./hero-film-model";
import { HeroFilmOverlay } from "./hero-film-overlay";

export interface HeroFilmPlayerProps {
  readonly locale: Locale;
  readonly assets: Readonly<Record<FilmChapterId, ArtAssetEntry>>;
}

/**
 * Zero-inline-style, web-native 24-second hero film wired into `HeroMediaSlot`.
 * Frame 1 (`plateTiger`) renders eagerly in SSR (`fetchPriority="high"`, 0 CLS);
 * frames 2-4 load lazily only after playback advances or a chapter is selected.
 */
export function HeroFilmPlayer({ locale, assets }: HeroFilmPlayerProps) {
  const copy = getFilmCopy(locale);
  const rootRef = useRef<HTMLElement>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReducedMotion(mq.matches);
      if (mq.matches) setPlaying(false);
    };
    sync();
    if (!mq.matches) setPlaying(true);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (el === null || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? true;
        setInView(visible);
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const effectivePlaying = playing && !reducedMotion && inView;

  useEffect(() => {
    if (!effectivePlaying) return undefined;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => advanceFilmSec(prev));
    }, FILM_TICK_MS);
    return () => window.clearInterval(timer);
  }, [effectivePlaying]);

  const activeIndex = chapterIndexAtSec(elapsedSec);
  const activeChapter = chapterAtIndex(activeIndex);
  const activeAsset = assets[activeChapter.id];

  return (
    <section
      ref={rootRef}
      aria-label={copy.regionLabel}
      data-testid="hero-film-player"
      data-chapter={activeChapter.id}
      data-playing={String(effectivePlaying)}
      data-reduced-motion={String(reducedMotion)}
      className="flex w-full flex-col bg-paper-deep"
    >
      <div className="relative aspect-[9/16] max-h-[55dvh] w-full overflow-hidden lg:aspect-[16/9] lg:max-h-none">
        <ArtPicture
          asset={activeAsset}
          locale={locale}
          priority={activeIndex === 0}
          sizes="(min-width: 1024px) 40vw, 100vw"
          className="h-full w-full"
          imgClassName="h-full w-full object-cover"
        />
        <span
          data-testid="hero-film-badge"
          className="absolute start-2 top-2 border-2 border-border bg-paper-raised px-2 py-0.5 text-label font-semibold text-ink"
        >
          {activeChapter.badge[locale]}
        </span>
        <HeroFilmOverlay chapterId={activeChapter.id} locale={locale} />
      </div>

      <div className="flex flex-col gap-2 border-t-2 border-border bg-paper-raised p-3">
        <p
          aria-live={effectivePlaying ? "off" : "polite"}
          data-testid="hero-film-caption"
          className="m-0 min-h-10 text-label font-medium leading-snug text-ink"
        >
          {activeChapter.caption[locale]}
        </p>
        {reducedMotion ? (
          <p
            id="hero-film-reduced-note"
            className="m-0 text-label text-ink-muted"
            data-testid="hero-film-reduced-note"
          >
            {copy.reducedMotionNote}
          </p>
        ) : null}
        <HeroFilmControls
          locale={locale}
          playing={effectivePlaying}
          disabled={reducedMotion}
          describedBy={reducedMotion ? "hero-film-reduced-note" : undefined}
          elapsedSec={elapsedSec}
          activeIndex={activeIndex}
          onTogglePlay={() => setPlaying((prev) => !prev)}
          onSelectChapter={(idx) => {
            const chapter = FILM_CHAPTERS[idx];
            if (chapter !== undefined) setElapsedSec(chapter.startSec);
            setPlaying(false);
          }}
        />
        {activeChapter.id === "preview" ? (
          <a
            href={localizePath(locale, "/studio")}
            data-testid="hero-film-cta"
            className="mj-focus-ring inline-flex min-h-11 w-full items-center justify-center border-2 border-border bg-iris px-3 text-small font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {copy.ctaLabel}
          </a>
        ) : null}
      </div>
    </section>
  );
}
