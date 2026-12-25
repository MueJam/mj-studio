import { Notice } from "../../../components/ui/notice";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ART_MANIFEST } from "../art";
import { PageIntro } from "../sections/page-intro";

export interface AboutPageViewProps {
  readonly locale: Locale;
}

export function AboutPageView({ locale }: AboutPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <PageIntro
        locale={locale}
        heading={dict.about.heading}
        lead={dict.about.lead}
        art={ART_MANIFEST.plateDancer}
        actions={
          <a
            href={localizePath(locale, "/studio")}
            className="mj-focus-ring inline-flex min-h-12 items-center border-2 border-border bg-iris px-6 text-base font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {dict.common.openStudio}
          </a>
        }
      />

      <section aria-labelledby="principles-heading" className="bg-paper-raised">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-24">
          <div className="lg:col-span-4">
            <h2 id="principles-heading" className="m-0 text-h2 font-bold text-ink">
              {dict.about.principlesHeading}
            </h2>
          </div>
          <div className="flex flex-col gap-8 lg:col-span-8">
            <dl className="m-0 flex flex-col border-t-2 border-border">
              {dict.about.principles.map((item) => (
                <div
                  key={item.title}
                  className="flex flex-col gap-2 border-b-2 border-border-subtle py-6"
                >
                  <dt className="text-h3 font-semibold text-ink">{item.title}</dt>
                  <dd className="m-0 max-w-2xl text-body leading-relaxed text-ink">{item.body}</dd>
                </div>
              ))}
            </dl>
            <Notice tone="info">{dict.common.browserScopeNote}</Notice>
          </div>
        </div>
      </section>
    </>
  );
}
