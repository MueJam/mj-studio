import Link from "next/link";
import type { ReactNode } from "react";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ART_MANIFEST, ArtPicture } from "../art";
import { AuthAwareHeroCta } from "./auth-aware-cta";

export interface HeroMediaSlotProps {
  readonly locale: Locale;
  /** Optional hero film seam populated by T-059; defaults to plateTiger poster with zero CLS. */
  readonly filmSlot?: ReactNode;
}

export function HeroMediaSlot({ locale, filmSlot }: HeroMediaSlotProps) {
  return (
    <div
      data-testid="hero-media-slot"
      className={
        filmSlot
          ? "relative w-full border-2 border-border bg-paper-deep"
          : "relative aspect-[4/5] w-full overflow-hidden border-2 border-border bg-paper-deep"
      }
    >
      {filmSlot ?? (
        <ArtPicture
          asset={ART_MANIFEST.plateTiger}
          locale={locale}
          priority
          sizes="(min-width: 1024px) 40vw, 100vw"
          className="h-full w-full"
          imgClassName="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

export interface HeroSectionProps {
  readonly locale: Locale;
  readonly filmSlot?: ReactNode;
}

export function HeroSection({ locale, filmSlot }: HeroSectionProps) {
  const dict = getDictionary(locale);

  return (
    <section className="border-b-2 border-border bg-paper">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-end gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
        <div className="flex flex-col items-start gap-6 lg:col-span-7">
          <h1 className="m-0 text-display font-bold text-ink">{dict.home.heading}</h1>
          <p className="m-0 max-w-2xl text-lead leading-relaxed text-ink">{dict.home.lead}</p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <AuthAwareHeroCta locale={locale} primaryLabel={dict.home.primaryCta} />
            <Link
              href={localizePath(locale, "/recipes")}
              className="mj-focus-ring inline-flex min-h-12 items-center justify-center border-2 border-border bg-paper-raised px-6 text-base font-semibold text-ink transition-colors duration-150 hover:bg-paper-deep motion-reduce:transition-none"
            >
              {dict.home.secondaryCta}
            </Link>
            <a
              data-testid="try-demo"
              href={localizePath(locale, "/studio")}
              className="mj-focus-ring inline-flex min-h-12 items-center justify-center px-3 text-small font-semibold text-ink-muted underline underline-offset-4 hover:text-ink"
            >
              {locale === "ar" ? "جرّب النسخة التجريبية" : "Try Demo"}
            </a>
          </div>
          <p className="m-0 max-w-xl border-s-2 border-cairo-blue ps-4 text-small font-medium text-ink">
            {dict.home.browserNote}
          </p>
        </div>

        <div className="lg:col-span-5">
          <HeroMediaSlot locale={locale} filmSlot={filmSlot} />
        </div>
      </div>
    </section>
  );
}
