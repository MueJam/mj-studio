import type { ReactNode } from "react";
import { cx } from "../../lib/cx";

export interface PageHeroProps {
  readonly title: string;
  readonly accent?: string;
  readonly lede: string;
  readonly tone?: "paper" | "deep";
  readonly align?: "start" | "center";
  readonly compact?: boolean;
  readonly actions?: ReactNode;
  readonly note?: ReactNode;
  readonly aside?: ReactNode;
}

export function PageHero({
  title,
  accent,
  lede,
  tone = "paper",
  align = "start",
  compact = false,
  actions,
  note,
  aside,
}: PageHeroProps) {
  const hasAside = aside !== undefined;
  const hasNote = note !== undefined;
  return (
    <section
      className={cx([
        "page-hero",
        "ambient-wash",
        `page-hero--${tone}`,
        `page-hero--${align}`,
        { "page-hero--compact": compact, "page-hero--split": hasAside },
      ])}
      aria-labelledby="page-title"
    >
      <div className="container page-hero__grid">
        <div className="page-hero__copy">
          <h1 id="page-title" className="page-hero__title">
            {title}
            {accent && (
              <span className="page-hero__accent">
                {" "}
                <em>{accent}</em>
              </span>
            )}
          </h1>
          <p className="page-hero__lede">{lede}</p>
          <div className="page-hero__actions">{actions}</div>
          {hasNote && <div className="page-hero__note">{note}</div>}
        </div>
        {hasAside && <div className="page-hero__aside">{aside}</div>}
      </div>
    </section>
  );
}

export default PageHero;
