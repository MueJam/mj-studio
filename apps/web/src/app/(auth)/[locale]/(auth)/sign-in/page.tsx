import { notFound } from "next/navigation";
import { isLocale } from "../../../../../lib/locale";

const COPY = {
  en: {
    heading: "Sign in to Muejam Studio",
    lead: "Sign-in is not available on this page yet. No credentials are collected here.",
    back: "Back to home",
  },
  ar: {
    heading: "تسجيل الدخول إلى استوديو معجم",
    lead: "تسجيل الدخول غير متاح في هذه الصفحة بعد. لا تُجمع أي بيانات اعتماد هنا.",
    back: "العودة إلى الرئيسية",
  },
} as const;

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4300db]";
const SECONDARY_LINK = `inline-flex min-h-11 items-center justify-center border-2 border-[#1b1714] px-5 text-base font-semibold text-[#1b1714] hover:bg-[#1b1714] hover:text-[#f6f0e6] ${FOCUS}`;

export default async function SignInPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const copy = COPY[locale];

  return (
    <main
      data-surface="auth"
      className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-6 px-4 py-16"
    >
      <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
        {copy.heading}
      </h1>
      <p className="text-lg leading-relaxed">{copy.lead}</p>
      <div className="pt-2">
        <a className={SECONDARY_LINK} href={`/${locale}`}>
          {copy.back}
        </a>
      </div>
    </main>
  );
}
