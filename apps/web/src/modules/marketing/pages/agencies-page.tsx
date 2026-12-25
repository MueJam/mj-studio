import Link from "next/link";
import { Notice } from "../../../components/ui/notice";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ART_MANIFEST } from "../art";
import { PageIntro } from "../sections/page-intro";

export interface AgenciesPageViewProps {
  readonly locale: Locale;
}

export function AgenciesPageView({ locale }: AgenciesPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <PageIntro
        locale={locale}
        heading={dict.agencies.heading}
        lead={dict.agencies.lead}
        art={ART_MANIFEST.plateRooftop}
        actions={
          <Link
            href={localizePath(locale, "/recipes")}
            className="mj-focus-ring inline-flex min-h-12 items-center border-2 border-border bg-iris px-6 text-base font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {dict.agencies.ctaLabel}
          </Link>
        }
      />

      <section aria-labelledby="agencies-workflow-heading" className="bg-paper-raised">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-24">
          <div className="lg:col-span-4">
            <h2 id="agencies-workflow-heading" className="m-0 text-h2 font-bold text-ink">
              {dict.agencies.workflowHeading}
            </h2>
          </div>
          <div className="flex flex-col gap-8 lg:col-span-8">
            <ol className="m-0 flex list-none flex-col border-t-2 border-border p-0">
              {dict.agencies.workflowSteps.map((step) => (
                <li
                  key={step.title}
                  className="flex flex-col gap-2 border-b-2 border-border-subtle py-6"
                >
                  <h3 className="m-0 text-h3 font-semibold text-ink">{step.title}</h3>
                  <p className="m-0 max-w-2xl text-body leading-relaxed text-ink">{step.body}</p>
                </li>
              ))}
            </ol>
            <Notice tone="info">{dict.agencies.handoffNote}</Notice>
          </div>
        </div>
      </section>
    </>
  );
}
