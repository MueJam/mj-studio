import type { RefObject, SubmitEvent } from "react";
import { WAITLIST_COPY, type WaitlistIntent, type WaitlistRole } from "../../data/waitlist";
import {
  type WaitlistErrorCode,
  type WaitlistFieldErrors,
  waitlistErrorMessages,
} from "../../lib/waitlist";
import { WaitlistAlert, WaitlistSuccess } from "./waitlist-feedback";
import { WaitlistEmailField, WaitlistIntentField, WaitlistRoleField } from "./waitlist-fields";
import { WaitlistHoneypot, WaitlistNoteField, WaitlistSubmitButton } from "./waitlist-note-submit";

export type WaitlistStatus = "idle" | "submitting" | "success";

export interface WaitlistFormViewProps {
  readonly status: WaitlistStatus;
  readonly submittedMode: "live" | "preview";
  readonly preview: boolean;
  readonly fieldErrors: WaitlistFieldErrors;
  readonly formError: WaitlistErrorCode | null;
  readonly email: string;
  readonly role: WaitlistRole;
  readonly intent: WaitlistIntent;
  readonly note: string;
  readonly showNote: boolean;
  readonly website: string;
  readonly planInterest: string;
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly emailRef: RefObject<HTMLInputElement | null>;
  readonly noteRef: RefObject<HTMLTextAreaElement | null>;
  readonly noteToggleRef: RefObject<HTMLButtonElement | null>;
  readonly summaryRef: RefObject<HTMLDivElement | null>;
  readonly successRef: RefObject<HTMLDivElement | null>;
  readonly onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  readonly onEmail: (value: string) => void;
  readonly onRole: (value: WaitlistRole) => void;
  readonly onIntent: (value: WaitlistIntent) => void;
  readonly onNote: (value: string) => void;
  readonly onWebsite: (value: string) => void;
  readonly onHideNote: () => void;
  readonly onShowNoteField: () => void;
  readonly onResetForm: () => void;
}

export default function WaitlistFormView(props: WaitlistFormViewProps) {
  const {
    status,
    submittedMode,
    preview,
    fieldErrors,
    formError,
    email,
    role,
    intent,
    note,
    showNote,
    website,
    planInterest,
    formRef,
    emailRef,
    noteRef,
    noteToggleRef,
    summaryRef,
    successRef,
    onSubmit,
    onEmail,
    onRole,
    onIntent,
    onNote,
    onWebsite,
    onHideNote,
    onShowNoteField,
    onResetForm,
  } = props;
  const copy = WAITLIST_COPY;
  if (status === "success") {
    return <WaitlistSuccess mode={submittedMode} successRef={successRef} onReset={onResetForm} />;
  }

  const fieldErrorMessages = waitlistErrorMessages(fieldErrors);
  const hasErrors = fieldErrorMessages.length > 0 || formError !== null;
  const submitting = status === "submitting";

  return (
    <form
      ref={formRef}
      className="waitlist-form"
      onSubmit={onSubmit}
      noValidate
      aria-busy={submitting}
    >
      {hasErrors && (
        <WaitlistAlert
          formError={formError}
          messages={fieldErrorMessages}
          summaryRef={summaryRef}
        />
      )}

      <WaitlistEmailField
        value={email}
        error={fieldErrors.email}
        inputRef={emailRef}
        onChange={onEmail}
      />

      <WaitlistRoleField value={role} error={fieldErrors.role} onChange={onRole} />

      <WaitlistIntentField value={intent} error={fieldErrors.intent} onChange={onIntent} />

      {planInterest && (
        <p className="waitlist-form__interest">
          {copy.interestTemplate.replace("{interest}", planInterest)}
        </p>
      )}

      <WaitlistNoteField
        show={showNote}
        value={note}
        error={fieldErrors.note}
        noteRef={noteRef}
        toggleRef={noteToggleRef}
        onChange={onNote}
        onHide={onHideNote}
        onShow={onShowNoteField}
      />

      <WaitlistHoneypot value={website} onChange={onWebsite} />

      <WaitlistSubmitButton submitting={submitting} />

      <p className="waitlist-form__privacy">{copy.privacyNote}</p>
      {preview && <p className="waitlist-form__preview">{copy.previewNotice}</p>}
    </form>
  );
}
