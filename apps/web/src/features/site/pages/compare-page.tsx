import { Card, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../../i18n";

export interface ComparePageProps {
  readonly locale?: Locale;
}

interface CompareRow {
  readonly featureEn: string;
  readonly featureAr: string;
  readonly muejam: string;
  readonly legacy: string;
}

const ROWS: readonly CompareRow[] = [
  {
    featureEn: "Arabic RTL caption shaping",
    featureAr: "تنسيق الترجمة العربية RTL",
    muejam: "Native",
    legacy: "Partial / Broken",
  },
  {
    featureEn: "Local-first WebGPU editing",
    featureAr: "مونتاج محلي عبر WebGPU",
    muejam: "Yes",
    legacy: "Upload required",
  },
  {
    featureEn: "Exact integer Flicks timing",
    featureAr: "توقيت Flicks الصحيح",
    muejam: "Yes",
    legacy: "Floating point",
  },
  {
    featureEn: "EGP billing (Paymob / Central Pay)",
    featureAr: "دفع بالجنيه المصري",
    muejam: "Yes",
    legacy: "USD card only",
  },
];

export function ComparePage({ locale }: ComparePageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.compare;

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
        <Card>
          <div className="mjs-table-scroll">
            <table>
              <caption>{copy.tableCaption}</caption>
              <thead>
                <tr>
                  <th scope="col">{activeLocale === "ar" ? "الميزة" : "Capability"}</th>
                  <th scope="col">{t.brandName}</th>
                  <th scope="col">
                    {activeLocale === "ar" ? "الأدوات التقليدية" : "Cloud-only editors"}
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((row) => (
                  <tr key={row.featureEn}>
                    <th scope="row">{activeLocale === "ar" ? row.featureAr : row.featureEn}</th>
                    <td>{row.muejam}</td>
                    <td>{row.legacy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </main>
    </div>
  );
}

export default ComparePage;
