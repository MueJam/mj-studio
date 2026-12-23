import {
  WAITLIST_COPY,
  WAITLIST_INTENTS,
  WAITLIST_ROLES,
  WAITLIST_STORAGE_KEY,
  type WaitlistIntent,
  type WaitlistRole,
} from "../data/waitlist";

export type WaitlistField = "email" | "role" | "intent" | "note";

export type WaitlistErrorCode =
  | "email_required"
  | "email_invalid"
  | "email_too_long"
  | "note_too_long"
  | "role_invalid"
  | "intent_invalid"
  | "rate_limited"
  | "server_error"
  | "request_failed"
  | "timeout"
  | "network_error"
  | "validation";

export type WaitlistFieldErrors = Partial<Record<WaitlistField, WaitlistErrorCode>>;

export function waitlistErrorMessage(code: WaitlistErrorCode): string {
  return WAITLIST_COPY.errors[code] ?? WAITLIST_COPY.errors.request_failed;
}

export function waitlistErrorMessages(errors: WaitlistFieldErrors): string[] {
  const messages: string[] = [];
  for (const code of Object.values(errors)) {
    if (!code) continue;
    const text = waitlistErrorMessage(code);
    if (!messages.includes(text)) messages.push(text);
  }
  return messages;
}

export interface WaitlistInput {
  email: string;
  role: string;
  intent: string;
  note: string;
  planInterest?: string;
  source?: string;
  website?: string;
}

export interface ValidatedWaitlist {
  email: string;
  role: WaitlistRole;
  intent: WaitlistIntent;
  note: string;
  planInterest: string;
  source: string;
  website: string;
}

export type WaitlistSubmitResult =
  | { ok: true; mode: "live" | "preview"; reference?: string }
  | { ok: false; code: WaitlistErrorCode; errors?: WaitlistFieldErrors };

export interface SubmitOptions {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  timeoutMs?: number;
  now?: () => Date;
}

interface WaitlistPayload {
  email: string;
  role: string;
  intent: string;
  planInterest: string;
  note: string;
  source: string;
  submittedAt: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_EMAIL_LEN = 254;
const MAX_NOTE_LEN = 400;
const MAX_STORED = 20;

/**
 * Allowlist of page slugs that may travel in `?from=`. Unknown values are dropped
 * before they reach the waitlist form state or payload.
 */
export const WAITLIST_FROM_SOURCES = [
  "demo",
  "pricing",
  "recipes",
  "for-agencies",
  "early-access",
  "sign-in",
  "sign-up",
  "forgot-password",
  "studio",
  "updates",
] as const;
export type WaitlistFromSource = (typeof WAITLIST_FROM_SOURCES)[number];

export function sanitizeWaitlistSource(value: unknown): string {
  if (typeof value !== "string") return "";
  const normalized = value.trim().toLowerCase();
  return (WAITLIST_FROM_SOURCES as readonly string[]).includes(normalized) ? normalized : "";
}

export function validateWaitlist(input: WaitlistInput): {
  errors: WaitlistFieldErrors;
  value?: ValidatedWaitlist;
} {
  const errors: WaitlistFieldErrors = {};
  const email = input.email.trim();
  const note = input.note.trim();
  const role = input.role;
  const intent = input.intent;

  if (!email) {
    errors.email = "email_required";
  } else if (email.length > MAX_EMAIL_LEN) {
    errors.email = "email_too_long";
  } else if (!EMAIL_PATTERN.test(email)) {
    errors.email = "email_invalid";
  }

  if (!(WAITLIST_ROLES as readonly string[]).includes(role)) {
    errors.role = "role_invalid";
  }

  if (!(WAITLIST_INTENTS as readonly string[]).includes(intent)) {
    errors.intent = "intent_invalid";
  }

  if (note.length > MAX_NOTE_LEN) {
    errors.note = "note_too_long";
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  return {
    errors,
    value: {
      email,
      role: role as WaitlistRole,
      intent: intent as WaitlistIntent,
      note,
      planInterest: (input.planInterest ?? "").slice(0, 80),
      source: (input.source ?? "").slice(0, 40),
      website: input.website ?? "",
    },
  };
}

function readPreviewList(storage: Pick<Storage, "getItem">, key: string): unknown[] {
  const raw = storage.getItem(key);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    // A corrupted preview list should not block future local submissions.
    return [];
  }
}

function savePreviewEntry(storage: SubmitOptions["storage"], entry: WaitlistPayload): void {
  if (!storage) return;
  try {
    const current = readPreviewList(storage, WAITLIST_STORAGE_KEY);
    const next = [...current, entry].slice(-MAX_STORED);
    storage.setItem(WAITLIST_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private browsing or a full store must never block the preview success state.
  }
}

function buildPayload(value: ValidatedWaitlist, now: () => Date): WaitlistPayload {
  return {
    email: value.email,
    role: value.role,
    intent: value.intent,
    planInterest: value.planInterest,
    note: value.note,
    source: value.source,
    submittedAt: now().toISOString(),
  };
}

function responseResult(response: Response): WaitlistSubmitResult {
  if (response.ok) return { ok: true, mode: "live" };
  if (response.status === 429) return { ok: false, code: "rate_limited" };
  if (response.status >= 500) return { ok: false, code: "server_error" };
  return { ok: false, code: "request_failed" };
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function submitLiveWaitlist(
  endpoint: string,
  payload: WaitlistPayload,
  options: SubmitOptions,
): Promise<WaitlistSubmitResult> {
  const doFetch = options.fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== "function") return { ok: false, code: "network_error" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const response = await doFetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      credentials: "omit",
      signal: controller.signal,
    });
    return responseResult(response);
  } catch (error) {
    return { ok: false, code: isAbortError(error) ? "timeout" : "network_error" };
  } finally {
    clearTimeout(timer);
  }
}

export async function submitWaitlist(
  input: WaitlistInput,
  options: SubmitOptions = {},
): Promise<WaitlistSubmitResult> {
  const { errors, value } = validateWaitlist(input);
  if (!value) return { ok: false, code: "validation", errors };

  // Honeypot: quietly accept without storing or sending.
  if (value.website.trim() !== "") {
    return { ok: true, mode: options.endpoint ? "live" : "preview", reference: "honeypot" };
  }

  const payload = buildPayload(value, options.now ?? (() => new Date()));
  const endpoint = (options.endpoint ?? "").trim();
  if (!endpoint) {
    savePreviewEntry(options.storage, payload);
    return { ok: true, mode: "preview" };
  }
  return submitLiveWaitlist(endpoint, payload, options);
}
