import { getDictionary, type Locale } from "../../../lib/i18n";
import { PageIntro } from "../sections/page-intro";

export interface DocsPageViewProps {
  readonly locale: Locale;
}

export function DocsPageView({ locale }: DocsPageViewProps) {
  const dict = getDictionary(locale);

  return (
    <>
      <PageIntro locale={locale} heading={dict.docs.heading} lead={dict.docs.lead} />

      <section className="bg-paper-raised">
        <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-10 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-24">
          <nav
            aria-label={dict.docs.heading}
            className="flex flex-col gap-2 lg:sticky lg:top-8 lg:col-span-4 lg:self-start"
          >
            <ul className="m-0 flex list-none flex-col border-t-2 border-border p-0">
              {dict.docs.sections.map((section) => (
                <li key={section.id} className="border-b border-border-subtle">
                  <a
                    href={`#${section.id}`}
                    className="mj-focus-ring flex min-h-11 items-center py-2 text-small font-semibold text-ink hover:text-iris"
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="flex flex-col border-t-2 border-border lg:col-span-8">
            {dict.docs.sections.map((section) => (
              <section
                key={section.id}
                id={section.id}
                aria-labelledby={`${section.id}-title`}
                className="flex scroll-mt-8 flex-col gap-3 border-b-2 border-border-subtle py-8"
              >
                <h2 id={`${section.id}-title`} className="m-0 text-h2 font-bold text-ink">
                  {section.title}
                </h2>
                <p className="m-0 max-w-prose text-body leading-relaxed text-ink">{section.body}</p>
              </section>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
