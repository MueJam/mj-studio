import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { fetchEdgeViewer } from "../../../../../lib/http";
import { isLocale } from "../../../../../lib/locale";

const COPY = {
  en: {
    brand: "Muejam Studio",
    heading: "Projects",
    lead: "The projects workspace is not available yet. No project list is loaded on this page.",
    openStudio: "View Studio",
    signIn: "Sign in",
    signedOut: "Not signed in",
  },
  ar: {
    brand: "استوديو معجم",
    heading: "المشاريع",
    lead: "مساحة المشاريع غير متاحة بعد. لا تُحمَّل قائمة مشاريع في هذه الصفحة.",
    openStudio: "عرض الاستوديو",
    signIn: "تسجيل الدخول",
    signedOut: "لست مسجّل الدخول",
  },
} as const;

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4300db]";
const BRAND_LINK = `inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-[#1b1714] ${FOCUS}`;
const PRIMARY_LINK = `inline-flex min-h-12 items-center justify-center border-2 border-[#1b1714] bg-[#4300db] px-6 text-base font-semibold text-[#f6f0e6] hover:bg-[#1b1714] ${FOCUS}`;
const SECONDARY_LINK = `inline-flex min-h-11 items-center justify-center border-2 border-[#1b1714] px-5 text-base font-semibold text-[#1b1714] hover:bg-[#1b1714] hover:text-[#f6f0e6] ${FOCUS}`;

export default async function ProjectsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = COPY[locale];
  const viewer = await fetchEdgeViewer(new Headers(await headers()));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b-2 border-[#1b1714]">
        <div className="mx-auto flex w-full max-w-3xl items-center px-4 py-1">
          <a className={BRAND_LINK} href={`/${locale}`}>
            {copy.brand}
          </a>
        </div>
      </header>
      <main
        data-surface="app"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-4 py-16"
      >
        <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
          {copy.heading}
        </h1>
        <p className="text-lg leading-relaxed">{copy.lead}</p>
        {viewer ? (
          <p data-testid="edge-viewer" className="text-base font-semibold text-[#1b1714]">
            {`${viewer.displayName} · ${viewer.email}`}
          </p>
        ) : (
          <p data-testid="signed-out" className="text-base font-semibold text-[#1b1714]">
            {copy.signedOut}
          </p>
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <a className={PRIMARY_LINK} href={`/${locale}/studio`}>
            {copy.openStudio}
          </a>
          {viewer ? null : (
            <a className={SECONDARY_LINK} href={`/${locale}/sign-in`}>
              {copy.signIn}
            </a>
          )}
        </div>
      </main>
    </div>
  );
}
