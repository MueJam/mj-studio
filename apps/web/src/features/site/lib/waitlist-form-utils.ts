import type { RefObject } from "react";
import type { WaitlistErrorCode, WaitlistFieldErrors } from "./waitlist";

export function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function firstInvalidField(errors: WaitlistFieldErrors): keyof WaitlistFieldErrors | null {
  for (const field of ["email", "intent", "role", "note"] as const) {
    if (errors[field]) return field;
  }
  return null;
}

export interface WaitlistFocusRefs {
  readonly formRef: RefObject<HTMLFormElement | null>;
  readonly emailRef: RefObject<HTMLInputElement | null>;
  readonly noteRef: RefObject<HTMLTextAreaElement | null>;
  readonly summaryRef: RefObject<HTMLDivElement | null>;
}

export function focusAfterErrors(
  errors: WaitlistFieldErrors,
  nextFormError: WaitlistErrorCode | null,
  refs: WaitlistFocusRefs,
): void {
  requestAnimationFrame(() => {
    const first = firstInvalidField(errors);
    if (first === "email") {
      refs.emailRef.current?.focus();
      return;
    }
    if (first) {
      refs.formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    if (nextFormError) refs.summaryRef.current?.focus();
  });
}
