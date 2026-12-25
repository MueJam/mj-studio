"use client";

import { useEffect, useState } from "react";
import { getAnalyticsClient } from "../../lib/analytics";
import type { Locale } from "../../lib/locale";
import { Button } from "../ui/button";
import { Dialog } from "../ui/dialog";
import { Notice } from "../ui/notice";
import { getConsentCopy } from "./consent-copy";
import { useAnalyticsConsent } from "./use-analytics-consent";

export interface ConsentPreferencesDialogProps {
  readonly locale: Locale;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function ConsentPreferencesDialog({
  locale,
  open,
  onOpenChange,
}: ConsentPreferencesDialogProps) {
  const copy = getConsentCopy(locale);
  const snapshot = useAnalyticsConsent();
  const [draftEnabled, setDraftEnabled] = useState(snapshot.effectiveGranted);

  useEffect(() => {
    if (open) setDraftEnabled(snapshot.effectiveGranted);
  }, [open, snapshot.effectiveGranted]);

  function handleSave(): void {
    getAnalyticsClient().setConsent(draftEnabled ? "granted" : "denied", "preferences", locale);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={copy.dialogTitle}
      description={copy.dialogDescription}
      closeLabel={copy.closeLabel}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {copy.cancelLabel}
          </Button>
          <Button type="button" variant="primary" data-testid="consent-save" onClick={handleSave}>
            {copy.saveLabel}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {snapshot.gpcActive ? (
          <Notice tone="info">
            <span data-testid="consent-gpc-notice">{copy.gpcNotice}</span>
          </Notice>
        ) : null}

        <div className="flex items-start justify-between gap-4 border-2 border-border-subtle bg-paper p-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-body font-semibold text-ink">{copy.switchLabel}</span>
            <span className="text-small text-ink-muted">{copy.switchDescription}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={draftEnabled}
            aria-label={copy.switchLabel}
            data-testid="consent-switch"
            onClick={() => setDraftEnabled((prev) => !prev)}
            className={`mj-focus-ring inline-flex min-h-11 shrink-0 items-center border-2 px-4 text-small font-semibold ${
              draftEnabled
                ? "border-border bg-iris text-on-iris"
                : "border-border bg-paper-raised text-ink hover:bg-paper-deep"
            }`}
          >
            {draftEnabled ? copy.statusOn : copy.statusOff}
          </button>
        </div>

        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 text-small font-bold text-ink">{copy.neverCollectedTitle}</h3>
          <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-small text-ink-muted">
            {copy.neverCollectedItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </Dialog>
  );
}
