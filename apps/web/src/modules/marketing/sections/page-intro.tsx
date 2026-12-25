import type { ReactNode } from "react";
import type { Locale } from "../../../lib/locale";
import { type ArtAssetEntry, ArtPicture } from "../art";

export interface PageIntroProps {
  readonly locale: Locale;
  readonly heading: string;
  readonly lead: string;
  readonly art?: ArtAssetEntry;
  readonly actions?: ReactNode;
}

export function PageIntro({ locale, heading, lead, art, actions }: PageIntroProps) {
  return (
    <section className="border-b-2 border-border bg-paper">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 items-end gap-10 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
        <div
          className={`flex flex-col items-start gap-6 ${art ? "lg:col-span-7" : "lg:col-span-10"}`}
        >
          <h1 className="m-0 text-h1 font-bold text-ink">{heading}</h1>
          <p className="m-0 max-w-2xl text-lead leading-relaxed text-ink">{lead}</p>
          {actions ? <div className="flex flex-wrap items-center gap-3 pt-1">{actions}</div> : null}
        </div>
        {art ? (
          <div className="lg:col-span-5">
            <div className="overflow-hidden border-2 border-border bg-paper-deep">
              <ArtPicture
                asset={art}
                locale={locale}
                priority
                sizes="(min-width: 1024px) 40vw, 100vw"
              />
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
