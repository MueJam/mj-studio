"use client";

import { SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import type { Locale } from "../../lib/locale";
import { getConsentCopy } from "./consent-copy";
import { ConsentPreferencesDialog } from "./consent-preferences-dialog";

export interface ConsentPreferencesButtonProps {
  readonly locale: Locale;
  readonly className?: string;
}

export function ConsentPreferencesButton({ locale, className }: ConsentPreferencesButtonProps) {
  const copy = getConsentCopy(locale);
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
        <span>{copy.preferencesLabel}</span>
      </button>
      {open ? (
        <ConsentPreferencesDialog locale={locale} open={open} onOpenChange={setOpen} />
      ) : null}
    </>
  );
}
