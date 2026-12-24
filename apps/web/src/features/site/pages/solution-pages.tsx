import { Badge, Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../../i18n";

export interface SolutionPageProps {
  readonly locale?: Locale;
}

const CREATOR_STEPS: ReadonlyArray<{
  readonly tag: string;
  readonly en: string;
  readonly ar: string;
}> = [
  {
    tag: "01 · Cut",
    en: "Remove pauses and filler words directly from the bilingual transcript.",
    ar: "احذف فترات الصمت والحشو مباشرةً من النص المفرّغ ثنائي اللغة.",
  },
  {
    tag: "02 · Reframe",
    en: "Publish 16:9, 9:16, 1:1, and 4:5 edits with zero caption drift.",
    ar: "صدّر مقاسات 16:9 و9:16 و1:1 و4:5 مع بقاء الترجمة متزامنة بدقة.",
  },
];

const MARKETER_STEPS: ReadonlyArray<{
  readonly tag: string;
  readonly en: string;
  readonly ar: string;
}> = [
  {
    tag: "Brand Kits",
    en: "Keep Arabic and English typography, colors, and logos consistent across campaigns.",
    ar: "حافظ على اتساق الخطوط والألوان والشعارات العربية والإنجليزية في كل حملة.",
  },
  {
    tag: "Recipes",
    en: "Turn winning ad structures into one-click repeatable Editing Recipes.",
    ar: "حوّل قوالب الإعلانات الناجحة إلى وصفات تحرير قابلة للتكرار بنقرة واحدة.",
  },
];

export function ContentCreatorsSolutionPage({ locale }: SolutionPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.contentCreators;

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader
          eyebrow={copy.eyebrow}
          title={copy.title}
          description={copy.description}
          actions={
            <a
              className="mj-btn"
              data-variant="primary"
              href={localizeHref(activeLocale, "/recipes")}
            >
              {t.nav.recipes}
            </a>
          }
        />
        <section aria-labelledby="creators-workflow-title">
          <h2 id="creators-workflow-title">{copy.workflowTitle}</h2>
          <div className="mjs-grid">
            {CREATOR_STEPS.map((step) => (
              <Card key={step.tag}>
                <CardHeader title={<Badge>{step.tag}</Badge>} />
                <p>{activeLocale === "ar" ? step.ar : step.en}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export function MarketersSolutionPage({ locale }: SolutionPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.marketers;

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader
          eyebrow={copy.eyebrow}
          title={copy.title}
          description={copy.description}
          actions={
            <a
              className="mj-btn"
              data-variant="primary"
              href={localizeHref(activeLocale, "/pricing")}
            >
              {t.nav.pricing}
            </a>
          }
        />
        <section aria-labelledby="marketers-campaign-title">
          <h2 id="marketers-campaign-title">{copy.campaignTitle}</h2>
          <div className="mjs-grid">
            {MARKETER_STEPS.map((step) => (
              <Card key={step.tag}>
                <CardHeader title={<Badge>{step.tag}</Badge>} />
                <p>{activeLocale === "ar" ? step.ar : step.en}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
