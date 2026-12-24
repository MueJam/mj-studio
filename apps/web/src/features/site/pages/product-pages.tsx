import { Badge, Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../../i18n";

export interface ProductPageProps {
  readonly locale?: Locale;
}

const TTS_FEATURES: ReadonlyArray<{
  readonly tag: string;
  readonly en: string;
  readonly ar: string;
}> = [
  {
    tag: "MSA & Egyptian",
    en: "Natural pacing across Modern Standard Arabic, Egyptian dialect, and English.",
    ar: "نبرة طبيعية بالفصحى واللهجة المصرية والإنجليزية.",
  },
  {
    tag: "Timeline Sync",
    en: "Generated narration aligns directly to Flicks markers on your sequence.",
    ar: "يتزامن التعليق الصوتي مباشرةً مع علامات الخط الزمني بدقة Flicks.",
  },
];

const CLONE_CONTROLS: ReadonlyArray<{
  readonly tag: string;
  readonly en: string;
  readonly ar: string;
}> = [
  {
    tag: "Consent",
    en: "Every custom voice profile requires explicit speaker verification before use.",
    ar: "يتطلب كل ملف صوتي مخصص توثيق موافقة صاحب الصوت قبل الاستخدام.",
  },
  {
    tag: "Audit",
    en: "Generation usage is tracked cleanly in your account credit ledger.",
    ar: "يُسجّل كل استخدام بوضوح في سجل أرصدة حسابك.",
  },
];

export function TextToSpeechProductPage({ locale }: ProductPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.tts;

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
        <section aria-labelledby="tts-features-title">
          <h2 id="tts-features-title">{copy.highlightTitle}</h2>
          <div className="mjs-grid">
            {TTS_FEATURES.map((item) => (
              <Card key={item.tag}>
                <CardHeader title={<Badge>{item.tag}</Badge>} />
                <p>{activeLocale === "ar" ? item.ar : item.en}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export function VoiceCloningProductPage({ locale }: ProductPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.voiceCloning;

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
        <section aria-labelledby="clone-controls-title">
          <h2 id="clone-controls-title">{copy.consentTitle}</h2>
          <div className="mjs-grid">
            {CLONE_CONTROLS.map((item) => (
              <Card key={item.tag}>
                <CardHeader title={<Badge>{item.tag}</Badge>} />
                <p>{activeLocale === "ar" ? item.ar : item.en}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
