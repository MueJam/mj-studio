import { notFound } from "next/navigation";
import { isLocale } from "../../../../lib/locale";

const COPY = {
  en: {
    brand: "Muejam Studio",
    signIn: "Sign in",
    navLabel: "Account",
    heading: "Cut video in your browser and keep your footage on your device",
    lead: "Muejam Studio is a local-first video editor for Arabic and English creators. Open the Studio to start a local project.",
    openStudio: "Open Studio",
  },
  ar: {
    brand: "استوديو معجم",
    signIn: "تسجيل الدخول",
    navLabel: "الحساب",
    heading: "حرّر الفيديو من متصفحك واحتفظ بلقطاتك على جهازك",
    lead: "استوديو معجم محرر فيديو محلي لصنّاع المحتوى بالعربية والإنجليزية. افتح الاستوديو لبدء مشروع محلي.",
    openStudio: "افتح الاستوديو",
  },
} as const;

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4300db]";
const BRAND_LINK = `inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-[#1b1714] ${FOCUS}`;
const NAV_LINK = `inline-flex min-h-11 items-center text-base font-semibold text-[#1b1714] underline decoration-2 underline-offset-4 ${FOCUS}`;
const PRIMARY_LINK = `inline-flex min-h-12 items-center justify-center border-2 border-[#1b1714] bg-[#4300db] px-6 text-base font-semibold text-[#f6f0e6] hover:bg-[#1b1714] ${FOCUS}`;

export default async function SiteHomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = COPY[locale];

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-[#1b1714]">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-1">
          <a className={BRAND_LINK} href={`/${locale}`}>
            {copy.brand}
          </a>
          <nav aria-label={copy.navLabel}>
            <a className={NAV_LINK} href={`/${locale}/sign-in`}>
              {copy.signIn}
            </a>
          </nav>
        </div>
      </header>
      <main
        data-surface="site"
        className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-4 py-16"
      >
        <h1 className="max-w-3xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
          {copy.heading}
        </h1>
        <p className="max-w-2xl text-lg leading-relaxed">{copy.lead}</p>
        <div className="pt-2">
          <a data-testid="go-studio" className={PRIMARY_LINK} href={`/${locale}/studio`}>
            {copy.openStudio}
          </a>
        </div>
      </main>
    </div>
  );
}
