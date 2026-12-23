import type { RefObject } from "react";
import { WAITLIST_COPY } from "../../data/waitlist";
import { type WaitlistErrorCode, waitlistErrorMessage } from "../../lib/waitlist";
import { ArrowIcon } from "./demo-icons";

interface NoteFieldProps {
  show: boolean;
  value: string;
  error?: WaitlistErrorCode;
  noteRef: RefObject<HTMLTextAreaElement | null>;
  toggleRef: RefObject<HTMLButtonElement | null>;
  onChange: (note: string) => void;
  onHide: () => void;
  onShow: () => void;
}

export function WaitlistNoteField({
  show,
  value,
  error,
  noteRef,
  toggleRef,
  onChange,
  onHide,
  onShow,
}: NoteFieldProps) {
  const copy = WAITLIST_COPY;
  if (!show) {
    return (
      <button
        ref={toggleRef}
        type="button"
        className="waitlist-form__note-toggle"
        aria-expanded="false"
        aria-controls="wl-note-wrap"
        onClick={onShow}
      >
        {copy.fields.note.toggle}
      </button>
    );
  }
  return (
    <div className="field" id="wl-note-wrap">
      <label className="field__label" htmlFor="wl-note">
        {copy.fields.note.label}
      </label>
      <textarea
        ref={noteRef}
        id="wl-note"
        name="note"
        className="field__input field__textarea"
        rows={3}
        placeholder={copy.fields.note.placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? "wl-note-error" : "wl-note-hint"}
      />
      {error ? (
        <p id="wl-note-error" className="field__error">
          {waitlistErrorMessage(error)}
        </p>
      ) : (
        <p id="wl-note-hint" className="field__hint">
          {copy.fields.note.hint}
        </p>
      )}
      <button
        type="button"
        className="waitlist-form__note-toggle"
        aria-controls="wl-note-wrap"
        onClick={onHide}
      >
        {copy.fields.note.hide}
      </button>
    </div>
  );
}

interface HoneypotProps {
  value: string;
  onChange: (value: string) => void;
}

export function WaitlistHoneypot({ value, onChange }: HoneypotProps) {
  const copy = WAITLIST_COPY;
  return (
    <div className="visually-hidden" aria-hidden="true">
      <label htmlFor="wl-website">{copy.fields.honeypot.label}</label>
      <input
        id="wl-website"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

interface SubmitButtonProps {
  submitting: boolean;
}

export function WaitlistSubmitButton({ submitting }: SubmitButtonProps) {
  const copy = WAITLIST_COPY;
  return (
    <button
      type="submit"
      className="btn btn--primary btn--lg btn--block waitlist-form__submit"
      disabled={submitting}
    >
      {submitting ? (
        <>
          <span className="waitlist-spinner" aria-hidden="true" />
          {copy.submitting}
        </>
      ) : (
        <>
          {copy.submit}
          <ArrowIcon />
        </>
      )}
    </button>
  );
}
