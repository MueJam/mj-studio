import { Badge, Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, useLocale } from "../../i18n";

export interface DocsPageProps {
  readonly locale?: Locale;
}

const GUIDES: ReadonlyArray<{
  readonly id: string;
  readonly tag: string;
  readonly titleEn: string;
  readonly titleAr: string;
  readonly bodyEn: string;
  readonly bodyAr: string;
}> = [
  {
    id: "flicks",
    tag: "Core",
    titleEn: "Exact Flicks Timing",
    titleAr: "التوقيت الدقيق بـ Flicks",
    bodyEn:
      "Every clip boundary is stored as an integer Flick (705,600,000 per second) for frame-exact cuts.",
    bodyAr: "يُحفظ كل حد مقطع كعدد صحيح بوحدة Flick لمنع أي انزياح زمني.",
  },
  {
    id: "rtl-captions",
    tag: "Captions",
    titleEn: "Arabic RTL & Bidi Captions",
    titleAr: "الترجمة العربية RTL",
    bodyEn:
      "Configure HarfBuzz-shaped Arabic captions with safe margins across 16:9, 9:16, 1:1, and 4:5.",
    bodyAr: "اضبط هوامش الترجمة العربية المتوافقة مع مقاسات العرض المختلفة بسهولة.",
  },
  {
    id: "webhooks",
    tag: "Billing",
    titleEn: "Paymob & Central Pay Webhooks",
    titleAr: "إشعارات الدفع Webhooks",
    bodyEn: "Credits settle atomically in PostgreSQL once signed payment webhooks are verified.",
    bodyAr: "تُضاف الأرصدة ذرياً في قاعدة البيانات فور التحقق من توقيع إشعار الدفع.",
  },
];

export function DocsPage({ locale }: DocsPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.docs;

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={copy.eyebrow} title={copy.title} description={copy.description} />
        <section aria-labelledby="docs-guides-title">
          <h2 id="docs-guides-title">{copy.quickstartTitle}</h2>
          <div className="mjs-grid">
            {GUIDES.map((guide) => (
              <Card key={guide.id}>
                <CardHeader
                  title={activeLocale === "ar" ? guide.titleAr : guide.titleEn}
                  action={<Badge>{guide.tag}</Badge>}
                />
                <p>{activeLocale === "ar" ? guide.bodyAr : guide.bodyEn}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default DocsPage;
