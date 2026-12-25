"use client";

import { SlidersHorizontal } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import type { Locale } from "../../lib/locale";

const ConsentPreferencesDialog = lazy(() =>
  import("./consent-preferences-dialog").then((m) => ({ default: m.ConsentPreferencesDialog })),
);

export interface ConsentPreferencesButtonProps {
  readonly locale: Locale;
  readonly className?: string;
}

export function ConsentPreferencesButton({ locale, className }: ConsentPreferencesButtonProps) {
  const label = locale === "ar" ? "إعدادات الخصوصية" : "Privacy settings";
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        data-testid="consent-prefs-trigger"
        onClick={() => setOpen(true)}
        className={`mj-focus-ring inline-flex min-h-11 items-center gap-2 text-small font-medium text-ink underline-offset-4 hover:text-iris hover:underline ${className ?? ""}`}
      >
        <SlidersHorizontal aria-hidden="true" className="size-4 shrink-0" />
        <span>{label}</span>
      </button>
      {open ? (
        <Suspense fallback={null}>
          <ConsentPreferencesDialog locale={locale} open={open} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </>
  );
}
