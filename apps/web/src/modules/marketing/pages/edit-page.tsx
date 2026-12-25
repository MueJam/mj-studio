import { Badge } from "../../../components/ui/badge";
import { Notice } from "../../../components/ui/notice";
import { getDictionary, type Locale, localizePath } from "../../../lib/i18n";
import { ART_MANIFEST } from "../art";
import { PageIntro } from "../sections/page-intro";

export interface EditPageViewProps {
  readonly locale: Locale;
}

export function EditPageView({ locale }: EditPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <PageIntro
        locale={locale}
        heading={dict.edit.heading}
        lead={dict.edit.lead}
        art={ART_MANIFEST.illustrationEdit}
        actions={
          <a
            href={localizePath(locale, "/studio")}
            className="mj-focus-ring inline-flex min-h-12 items-center border-2 border-border bg-iris px-6 text-base font-semibold text-on-iris hover:bg-iris-pressed"
          >
            {dict.edit.ctaLabel}
          </a>
        }
      />

      <section
        aria-labelledby="edit-capabilities-heading"
        className="border-b-2 border-border bg-paper-raised"
      >
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-8 px-4 py-16 sm:px-6 lg:px-8 lg:py-24">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="edit-capabilities-heading" className="m-0 text-h2 font-bold text-ink">
              {dict.edit.capabilitiesHeading}
            </h2>
            <Badge tone="success">{dict.common.liveBadge}</Badge>
          </div>
          <dl className="m-0 grid grid-cols-1 gap-x-10 border-t-2 border-border md:grid-cols-2">
            {dict.edit.capabilities.map((item) => (
              <div
                key={item.title}
                className="flex flex-col gap-2 border-b-2 border-border-subtle py-6"
              >
                <dt className="text-h3 font-semibold text-ink">{item.title}</dt>
                <dd className="m-0 text-body leading-relaxed text-ink">{item.body}</dd>
              </div>
            ))}
          </dl>
          <Notice tone="info" title={dict.edit.scopeTitle} className="max-w-3xl">
            {dict.edit.scopeBody}
          </Notice>
        </div>
      </section>
    </>
  );
}
