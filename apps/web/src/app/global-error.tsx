"use client";

import "../styles/foundation.css";
import { RuntimeStyleGuard } from "../components/ui/runtime-style-guard";
import { fontVariables } from "../styles/fonts";

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
const PRIMARY_BUTTON = `inline-flex min-h-11 items-center justify-center border-2 border-border bg-iris px-5 text-base font-semibold text-on-iris hover:bg-ink ${FOCUS}`;
const HOME_LINK = `inline-flex min-h-11 items-center justify-center border-2 border-border px-5 text-base font-semibold text-ink hover:bg-ink hover:text-paper ${FOCUS}`;

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en" dir="ltr" className={fontVariables}>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-16">
          <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
            Something went wrong
          </h1>
          <p className="max-w-xl text-lg leading-relaxed">
            The page could not be loaded. Try again or return to Muejam Studio.
          </p>
          <p lang="ar" dir="rtl" className="max-w-xl text-base leading-relaxed">
            تعذّر تحميل الصفحة. حاول مرة أخرى أو ارجع إلى استوديو معجم.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button type="button" className={PRIMARY_BUTTON} onClick={() => reset()}>
              Try again
            </button>
            <a className={HOME_LINK} href="/en" lang="en" hrefLang="en">
              English home
            </a>
            <a className={HOME_LINK} href="/ar" lang="ar" hrefLang="ar">
              الصفحة الرئيسية بالعربية
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
