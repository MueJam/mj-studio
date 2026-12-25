import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "../styles/foundation.css";

export const metadata: Metadata = {
  title: "Page not found · Muejam Studio",
  description:
    "The page you requested does not exist. Choose Arabic or English to return to Muejam Studio.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export const dynamic = "force-dynamic";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#4300db]";
const HOME_LINK = `inline-flex min-h-11 items-center justify-center border-2 border-[#1b1714] px-5 text-base font-semibold text-[#1b1714] hover:bg-[#1b1714] hover:text-[#f6f0e6] ${FOCUS}`;

export default async function GlobalNotFound() {
  await headers();
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-dvh bg-[#f6f0e6] text-[#1b1714] antialiased">
        <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-16">
          <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
            Page not found
          </h1>
          <p className="max-w-xl text-lg leading-relaxed">
            The page you requested does not exist. Choose a language to return to Muejam Studio.
          </p>
          <section
            lang="ar"
            dir="rtl"
            aria-labelledby="not-found-ar-heading"
            className="flex flex-col gap-2 border-t-2 border-[#1b1714] pt-6"
          >
            <h2 id="not-found-ar-heading" className="text-2xl font-bold leading-tight">
              الصفحة غير موجودة
            </h2>
            <p className="max-w-xl text-lg leading-relaxed">
              الصفحة التي طلبتها غير متاحة. اختر اللغة للعودة إلى استوديو معجم.
            </p>
          </section>
          <nav aria-label="Return home" className="flex flex-wrap gap-3 pt-2">
            <a className={HOME_LINK} href="/en" lang="en" hrefLang="en">
              English home
            </a>
            <a className={HOME_LINK} href="/ar" lang="ar" hrefLang="ar">
              الصفحة الرئيسية بالعربية
            </a>
          </nav>
        </main>
      </body>
    </html>
  );
}
