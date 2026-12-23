import { type SubmitEvent, useEffect, useRef, useState } from "react";
import { getPlanInterest } from "../../data/plans";
import type { WaitlistIntent, WaitlistRole } from "../../data/waitlist";
import {
  sanitizeWaitlistSource,
  submitWaitlist,
  validateWaitlist,
  type WaitlistErrorCode,
  type WaitlistFieldErrors,
} from "../../lib/waitlist";
import { focusAfterErrors, safeStorage } from "../../lib/waitlist-form-utils";
import WaitlistFormView, {
  type WaitlistFormViewProps,
  type WaitlistStatus,
} from "./waitlist-form-view";

interface Props {
  endpoint?: string;
}

export default function WaitlistForm({ endpoint = "" }: Props) {
  const preview = endpoint.trim() === "";

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<WaitlistRole>("");
  const [intent, setIntent] = useState<WaitlistIntent>("updates");
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [website, setWebsite] = useState("");
  const [planInterest, setPlanInterest] = useState("");
  const [source, setSource] = useState("");

  const [status, setStatus] = useState<WaitlistStatus>("idle");
  const [fieldErrors, setFieldErrors] = useState<WaitlistFieldErrors>({});
  const [formError, setFormError] = useState<WaitlistErrorCode | null>(null);
  const [submittedMode, setSubmittedMode] = useState<"live" | "preview">("preview");

  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const noteToggleRef = useRef<HTMLButtonElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const focusRefs = { formRef, emailRef, noteRef, summaryRef };

  /* Read allowlisted URL context after hydration; SSR stays on defaults. */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const interest = getPlanInterest(params.get("plan"));
    setIntent(interest.intent);
    setPlanInterest(interest.interestLabel);
    setSource(sanitizeWaitlistSource(params.get("from")));
  }, []);

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submittingRef.current) return;

    const input = { email, role, intent, note, planInterest, source, website };
    const check = validateWaitlist(input);
    if (!check.value) {
      setFieldErrors(check.errors);
      setFormError(null);
      focusAfterErrors(check.errors, null, focusRefs);
      return;
    }

    submittingRef.current = true;
    setStatus("submitting");
    setFieldErrors({});
    setFormError(null);

    const result = await submitWaitlist(input, {
      endpoint,
      storage: safeStorage(),
    });

    submittingRef.current = false;

    if (result.ok) {
      setSubmittedMode(result.mode);
      setStatus("success");
      requestAnimationFrame(() => successRef.current?.focus());
      return;
    }

    setStatus("idle");
    if (result.errors) {
      setFieldErrors(result.errors);
      setFormError(null);
      focusAfterErrors(result.errors, null, focusRefs);
    } else {
      setFieldErrors({});
      setFormError(result.code);
      focusAfterErrors({}, result.code, focusRefs);
    }
  };

  const resetForm = () => {
    setStatus("idle");
    setEmail("");
    setFieldErrors({});
    setFormError(null);
    requestAnimationFrame(() => emailRef.current?.focus());
  };

  const hideNote = () => {
    setShowNote(false);
    setNote("");
    setFieldErrors((previous) => {
      if (!previous.note) return previous;
      const next = { ...previous };
      delete next.note;
      return next;
    });
    requestAnimationFrame(() => noteToggleRef.current?.focus());
  };

  const showNoteField = () => {
    setShowNote(true);
    requestAnimationFrame(() => noteRef.current?.focus());
  };

  const view: WaitlistFormViewProps = {
    ...{ status, submittedMode, preview, fieldErrors, formError, email, role, intent, note },
    ...{ showNote, website, planInterest, formRef, emailRef, noteRef, noteToggleRef },
    ...{ summaryRef, successRef, onEmail: setEmail, onRole: setRole, onIntent: setIntent },
    ...{ onNote: setNote, onWebsite: setWebsite },
    ...{ onHideNote: hideNote, onShowNoteField: showNoteField, onResetForm: resetForm },
    onSubmit: (event) => void handleSubmit(event),
  };
  return <WaitlistFormView {...view} />;
}
