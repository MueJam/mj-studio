import { Badge } from "../../../components/ui/badge";
import { getDictionary, type Locale } from "../../../lib/i18n";
import { ART_MANIFEST, ArtPicture } from "../art";

export interface ProofBandProps {
  readonly locale: Locale;
}

export function ProofBand({ locale }: ProofBandProps) {
  const dict = getDictionary(locale);

  return (
    <section aria-labelledby="proof-heading" className="border-b-2 border-border bg-paper-raised">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-24">
        <div className="flex flex-col gap-6 lg:col-span-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="proof-heading" className="m-0 text-h2 font-bold text-ink">
              {dict.home.proofHeading}
            </h2>
            <Badge tone="success">{dict.common.liveBadge}</Badge>
          </div>
          <div className="overflow-hidden border-2 border-border bg-paper">
            <ArtPicture
              asset={ART_MANIFEST.illustrationEdit}
              locale={locale}
              sizes="(min-width: 1024px) 38vw, 100vw"
            />
          </div>
        </div>

        <dl className="m-0 flex flex-col border-t-2 border-border lg:col-span-7">
          {dict.home.proofItems.map((item) => (
            <div
              key={item.title}
              className="grid grid-cols-1 gap-2 border-b-2 border-border-subtle py-6 sm:grid-cols-12 sm:gap-6"
            >
              <dt className="text-h3 font-semibold text-ink sm:col-span-5">{item.title}</dt>
              <dd className="m-0 text-body leading-relaxed text-ink sm:col-span-7">{item.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
