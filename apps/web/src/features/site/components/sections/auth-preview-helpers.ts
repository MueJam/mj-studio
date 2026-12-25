import { AUTH_ERRORS } from "../../data/auth";
import type { AuthFormValues } from "../../lib/auth-submit";
import type { AuthFormErrors } from "./auth-preview-form";

export type AuthPreviewStatus = "idle" | "submitting" | "success";

export const EMPTY_AUTH_VALUES: AuthFormValues = { email: "", password: "", confirm: "" };

export function collectAuthMessages(errors: AuthFormErrors): string[] {
  const messages: string[] = [];
  for (const code of Object.values(errors)) {
    if (!code) continue;
    const text = AUTH_ERRORS[code];
    if (text && !messages.includes(text)) messages.push(text);
  }
  return messages;
}

export function focusAuthField(
  field: string | undefined,
  form: HTMLFormElement | null,
  alert: HTMLDivElement | null,
): void {
  requestAnimationFrame(() => {
    if (field === undefined) {
      alert?.focus();
      return;
    }
    form?.querySelector<HTMLInputElement>(`[name="${field}"]`)?.focus();
  });
}
