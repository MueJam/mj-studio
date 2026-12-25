import { notFound } from "next/navigation";
import { isLocale } from "../../../../lib/locale";

const COPY = {
  en: {
    brand: "Muejam Studio",
    navLabel: "Site navigation",
    back: "Back to site",
    heading: "Studio",
    lead: "The editor is not available yet. No project is opened or saved on this page.",
  },
  ar: {
    brand: "استوديو معجم",
    navLabel: "التنقل في الموقع",
    back: "العودة إلى الموقع",
    heading: "الاستوديو",
    lead: "المحرر غير متاح بعد. لا يُفتح أي مشروع أو يُحفظ في هذه الصفحة.",
  },
} as const;

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4300db]";
const BRAND_TEXT =
  "inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-[#1b1714]";
const NAV_LINK = `inline-flex min-h-11 items-center text-base font-semibold text-[#1b1714] underline decoration-2 underline-offset-4 ${FOCUS}`;

export default async function StudioPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = COPY[locale];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-[#1b1714]">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-1">
          <span className={BRAND_TEXT}>{copy.brand}</span>
          <nav aria-label={copy.navLabel}>
            <a data-testid="go-site" className={NAV_LINK} href={`/${locale}`}>
              {copy.back}
            </a>
          </nav>
        </div>
      </header>
      <main
        data-surface="studio"
        data-document="studio"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-16"
      >
        <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          {copy.heading}
        </h1>
        <p className="max-w-xl text-lg leading-relaxed">{copy.lead}</p>
      </main>
    </div>
  );
}
