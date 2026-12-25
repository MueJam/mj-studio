"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "../../components/ui/button";
import { Dialog } from "../../components/ui/dialog";
import { Field } from "../../components/ui/field";
import { Notice } from "../../components/ui/notice";
import { CONTROL_BASE } from "../../components/ui/styles";
import { formatEgp, type Locale } from "../../lib/i18n";
import type { AdminCopy } from "./admin-copy";
import type { AdminPaymentSessionDto } from "./admin-payments-api";

export interface ReviewTarget {
  readonly session: AdminPaymentSessionDto;
  readonly decision: "approve" | "reject";
}

export function AdminReviewDialog({
  locale,
  copy,
  target,
  busy,
  error,
  onCancel,
  onConfirm,
}: {
  readonly locale: Locale;
  readonly copy: AdminCopy;
  readonly target: ReviewTarget | null;
  readonly busy: boolean;
  readonly error: string | null;
  readonly onCancel: () => void;
  readonly onConfirm: (note: string) => void;
}) {
  const noteId = useId();
  const [note, setNote] = useState("");

  useEffect(() => {
    if (target !== null) setNote("");
  }, [target]);

  const isApprove = target?.decision === "approve";
  return (
    <Dialog
      open={target !== null}
      closeLabel={copy.closeLabel}
      title={isApprove ? copy.dialogApproveTitle : copy.dialogRejectTitle}
      description={isApprove ? copy.dialogApproveDesc : copy.dialogRejectDesc}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>
            {copy.cancelLabel}
          </Button>
          <Button
            type="button"
            disabled={busy}
            data-testid="admin-review-confirm"
            onClick={() => onConfirm(note)}
          >
            {busy ? copy.submittingLabel : isApprove ? copy.confirmApprove : copy.confirmReject}
          </Button>
        </div>
      }
    >
      {target !== null ? (
        <div className="flex flex-col gap-3">
          <p className="text-small text-ink-muted">
            <strong className="text-ink">
              {target.session.planTier} · {target.session.billingPeriod}
            </strong>{" "}
            —{" "}
            <span className="font-mono tabular-nums">
              {formatEgp(target.session.amountCents / 100, locale)}
            </span>
          </p>
          <Field id={noteId} label={copy.reviewNoteLabel} description={copy.reviewNoteHint}>
            <textarea
              id={noteId}
              rows={3}
              maxLength={500}
              value={note}
              aria-describedby={`${noteId}-description`}
              data-testid="admin-review-note"
              onChange={(e) => setNote(e.target.value)}
              className={CONTROL_BASE}
            />
          </Field>
          {error !== null ? <Notice tone="error">{error}</Notice> : null}
        </div>
      ) : null}
    </Dialog>
  );
}
