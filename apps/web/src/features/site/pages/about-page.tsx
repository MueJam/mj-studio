import { Badge, Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../../i18n";

export interface AboutPageProps {
  readonly locale?: Locale;
}

const PILLARS: ReadonlyArray<{ readonly ar: string; readonly en: string; readonly tag: string }> = [
  {
    tag: "Flicks",
    en: "Exact 705,600,000 Hz integer timing eliminates cumulative audio/video drift.",
    ar: "توقيت صحيح بدقة 705,600,000 هرتز يمنع انزياح الصوت عن الصورة.",
  },
  {
    tag: "WebGPU",
    en: "Local-first frame rendering keeps source footage on your device until you export.",
    ar: "تصيير محلي عبر WebGPU يبقي ملفاتك على جهازك حتى لحظة التصدير.",
  },
  {
    tag: "RTL",
    en: "First-class Arabic shaping, bidi captions, and Cairo-native Neo-Cairo typography.",
    ar: "دعم أصيل للعربية وتشكيل الحروف والترجمة ثنائية الاتجاه بخطوط عربية واضحة.",
  },
];

export function AboutPage({ locale }: AboutPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.about;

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
              href={localizeHref(activeLocale, "/sign-up")}
            >
              {t.nav.signUp}
            </a>
          }
        />
        <Card>
          <CardHeader title={copy.missionTitle} description={copy.missionBody} />
        </Card>
        <section aria-labelledby="about-pillars-title">
          <h2 id="about-pillars-title">
            {activeLocale === "ar" ? "ركائز المنصة" : "Engineering pillars"}
          </h2>
          <div className="mjs-grid">
            {PILLARS.map((pillar) => (
              <Card key={pillar.tag}>
                <CardHeader title={<Badge>{pillar.tag}</Badge>} />
                <p>{activeLocale === "ar" ? pillar.ar : pillar.en}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default AboutPage;
