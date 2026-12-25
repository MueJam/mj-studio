"use client";

import "../styles/foundation.css";
import { RuntimeStyleGuard } from "../components/ui/runtime-style-guard";
import { AR_COMMON, AR_SYSTEM } from "../content/ar/core";
import { EN_COMMON, EN_SYSTEM } from "../content/en/core";
import { fontVariables } from "../styles/fonts";

const PRIMARY_BUTTON =
  "mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-iris px-5 text-base font-semibold text-on-iris hover:bg-iris-pressed";
const HOME_LINK =
  "mj-focus-ring inline-flex min-h-11 items-center justify-center border-2 border-border bg-paper-raised px-5 text-base font-semibold text-ink hover:bg-paper-deep";

export default function GlobalError({ reset }: { reset: () => void }) {
  return (
    <html lang="en" dir="ltr" className={fontVariables}>
      <body className="min-h-dvh bg-paper text-ink antialiased">
        <RuntimeStyleGuard />
        <main
          data-testid="global-error"
          className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col justify-center gap-6 px-4 py-16"
        >
          <section role="alert" className="flex flex-col gap-3">
            <h1 className="m-0 text-h1 font-bold text-ink">{EN_SYSTEM.globalErrorTitle}</h1>
            <p className="m-0 max-w-xl text-lead leading-relaxed text-ink">
              {EN_SYSTEM.globalErrorBody}
            </p>
          </section>
          <section
            lang="ar"
            dir="rtl"
            aria-labelledby="global-error-ar-heading"
            className="flex flex-col gap-2 border-t-2 border-border pt-6"
          >
            <h2 id="global-error-ar-heading" className="m-0 text-h2 font-bold text-ink">
              {AR_SYSTEM.globalErrorTitle}
            </h2>
            <p className="m-0 max-w-xl text-lead leading-relaxed text-ink">
              {AR_SYSTEM.globalErrorBody}
            </p>
          </section>
          <div className="flex flex-wrap gap-3 pt-2">
            <button type="button" className={PRIMARY_BUTTON} onClick={() => reset()}>
              {EN_COMMON.retry}
            </button>
            <a className={HOME_LINK} href="/en" lang="en" hrefLang="en">
              {EN_COMMON.backHome}
            </a>
            <a className={HOME_LINK} href="/ar" lang="ar" hrefLang="ar">
              {AR_COMMON.backHome}
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
