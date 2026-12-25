"use client";

import Link from "next/link";
import { type FormEvent, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { Field } from "../../components/ui/field";
import { Notice } from "../../components/ui/notice";
import { CONTROL_BASE } from "../../components/ui/styles";
import type { Locale } from "../../lib/locale";
import { submitManualPayment } from "./billing-api";
import type { BillingProductSpec } from "./billing-catalog";
import type { BillingCopy } from "./billing-copy";

export function ManualReceiptForm({
  locale,
  copy,
  product,
}: {
  readonly locale: Locale;
  readonly copy: BillingCopy;
  readonly product: BillingProductSpec;
}) {
  const fileId = useId();
  const noteId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  if (!product.supportsManualReceipt) {
    return (
      <section
        className="flex flex-col gap-2 border-2 border-border-subtle bg-paper-raised p-5"
        data-testid="manual-receipt-unavailable"
      >
        <h2 className="text-h3 font-bold text-ink">{copy.manualSectionTitle}</h2>
        <p className="text-small text-ink-muted">{copy.manualTopupUnavailable}</p>
      </section>
    );
  }

  function mapError(reason?: string): string {
    switch (reason) {
      case "invalid_type":
        return copy.manualErrType;
      case "empty":
        return copy.manualErrEmpty;
      case "too_large":
      case "payload_too_large":
        return copy.manualErrSize;
      case "note_too_long":
        return copy.manualErrNoteLen;
      default:
        return copy.manualErrFailed;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || file === null) {
      if (file === null) setError(copy.manualErrType);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await submitManualPayment({ product, file, referenceNote: note });
    setBusy(false);
    if (!result.ok) {
      setError(mapError(result.reason));
      return;
    }
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <section
        className="flex flex-col gap-3 border-2 border-border bg-paper-raised p-5"
        data-testid="manual-receipt-success"
      >
        <Notice tone="success" title={copy.manualSuccessTitle}>
          {copy.manualSuccessBody}
        </Notice>
        <Link
          href={`/${locale}/billing`}
          className="mj-focus-ring inline-flex min-h-11 w-fit items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink hover:bg-paper-deep"
        >
          {copy.backToBilling}
        </Link>
      </section>
    );
  }

  return (
    <section
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-5"
      data-testid="manual-receipt-section"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-h3 font-bold text-ink">{copy.manualSectionTitle}</h2>
        <p className="text-small text-ink-muted">{copy.manualSectionDesc}</p>
      </div>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Field id={fileId} label={copy.manualFileLabel} required>
          <input
            id={fileId}
            type="file"
            accept="image/png,image/webp"
            data-testid="manual-receipt-file"
            onChange={(e) => {
              setError(null);
              setFile(e.target.files?.[0] ?? null);
            }}
            className={`${CONTROL_BASE} py-2`}
          />
        </Field>
        <Field id={noteId} label={copy.manualNoteLabel} description={copy.manualNoteHint}>
          <textarea
            id={noteId}
            rows={3}
            maxLength={500}
            value={note}
            aria-describedby={`${noteId}-description`}
            data-testid="manual-receipt-note"
            onChange={(e) => setNote(e.target.value)}
            className={CONTROL_BASE}
          />
        </Field>
        {error !== null ? (
          <div data-testid="manual-receipt-error">
            <Notice tone="error">{error}</Notice>
          </div>
        ) : null}
        <Button type="submit" disabled={busy} data-testid="manual-receipt-submit">
          {busy ? copy.manualSubmittingLabel : copy.manualSubmitLabel}
        </Button>
      </form>
    </section>
  );
}
