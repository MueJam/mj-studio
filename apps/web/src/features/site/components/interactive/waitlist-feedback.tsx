import type { RefObject } from "react";
import { WAITLIST_COPY } from "../../data/waitlist";
import { type WaitlistErrorCode, waitlistErrorMessage } from "../../lib/waitlist";
import { CheckIcon } from "./demo-icons";

interface SuccessProps {
  mode: "live" | "preview";
  successRef: RefObject<HTMLDivElement | null>;
  onReset: () => void;
}

export function WaitlistSuccess({ mode, successRef, onReset }: SuccessProps) {
  const copy = WAITLIST_COPY;
  return (
    <div className="waitlist-success" role="status" tabIndex={-1} ref={successRef} data-mode={mode}>
      <span className="waitlist-success__icon" aria-hidden="true">
        <CheckIcon size={22} />
      </span>
      <span className="badge badge--iris">
        {mode === "preview" ? copy.success.previewBadge : copy.success.liveBadge}
      </span>
      <h3 className="waitlist-success__title">{copy.success.title}</h3>
      <p className="waitlist-success__body">
        {mode === "preview" ? copy.success.previewBody : copy.success.liveBody}
      </p>
      <button type="button" className="btn btn--secondary" onClick={onReset}>
        {copy.success.reset}
      </button>
    </div>
  );
}

interface AlertProps {
  formError: WaitlistErrorCode | null;
  messages: string[];
  summaryRef: RefObject<HTMLDivElement | null>;
}

export function WaitlistAlert({ formError, messages, summaryRef }: AlertProps) {
  const copy = WAITLIST_COPY;
  return (
    <div className="waitlist-alert" role="alert" tabIndex={-1} ref={summaryRef}>
      <p className="waitlist-alert__title">
        {formError ? waitlistErrorMessage(formError) : copy.errors.summaryTitle}
      </p>
      {messages.length > 0 && (
        <ul className="waitlist-alert__list">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
