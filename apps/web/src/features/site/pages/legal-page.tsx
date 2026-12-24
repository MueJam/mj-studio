import { Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, useLocale } from "../../i18n";

export interface LegalPageProps {
  readonly locale?: Locale;
}

const POLICIES: ReadonlyArray<{
  readonly id: string;
  readonly titleEn: string;
  readonly titleAr: string;
  readonly bodyEn: string;
  readonly bodyAr: string;
}> = [
  {
    id: "privacy",
    titleEn: "Local-first media privacy",
    titleAr: "خصوصية الملفات المحلية",
    bodyEn:
      "Editing happens in your browser. Account records store only profile, billing ledger, and project metadata.",
    bodyAr:
      "يتم التحرير داخل متصفحك. تخزن الحسابات بيانات الملف الشخصي والفوترة وميتاداتا المشاريع فقط.",
  },
  {
    id: "voice-consent",
    titleEn: "Voice cloning consent",
    titleAr: "موافقة استنساخ الصوت",
    bodyEn:
      "Custom voice profiles require verifiable speaker consent before synthesis is unlocked.",
    bodyAr: "تتطلب ملفات الصوت المخصصة موافقة صريحة وموثّقة من صاحب الصوت قبل التفعيل.",
  },
  {
    id: "egp-billing",
    titleEn: "EGP billing & refunds",
    titleAr: "الفوترة بالجنيه المصري والاسترداد",
    bodyEn:
      "Payments are processed in EGP through Paymob, Central Pay, or reviewed bank transfer receipts.",
    bodyAr:
      "تتم المدفوعات بالجنيه المصري عبر Paymob أو Central Pay أو إيصالات التحويل البنكي المراجَعة.",
  },
];

export function LegalPage({ locale }: LegalPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.legal;

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={copy.eyebrow} title={copy.title} description={copy.description} />
        <p>{copy.updatedLabel}</p>
        <section aria-labelledby="legal-policies-title">
          <h2 id="legal-policies-title">{copy.summaryTitle}</h2>
          <div className="mjs-grid">
            {POLICIES.map((policy) => (
              <Card key={policy.id}>
                <CardHeader title={activeLocale === "ar" ? policy.titleAr : policy.titleEn} />
                <p>{activeLocale === "ar" ? policy.bodyAr : policy.bodyEn}</p>
              </Card>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

export default LegalPage;
