export const AUTH_MODES = ["sign-in", "sign-up", "forgot-password"] as const;
export type AuthMode = (typeof AUTH_MODES)[number];

export type AuthField = "email" | "password" | "confirm";

export type AuthErrorCode =
  | "email_required"
  | "email_invalid"
  | "email_too_long"
  | "password_required"
  | "password_too_short"
  | "confirm_required"
  | "confirm_mismatch";

export type AuthArtKey = "arch" | "tea" | "rooftop";

export const AUTH_ART: Record<AuthMode, { key: AuthArtKey; index: string; caption: string }> = {
  "sign-in": {
    key: "arch",
    index: "Studio note",
    caption: "Back to the cutting room",
  },
  "sign-up": {
    key: "tea",
    index: "Studio note",
    caption: "Calm tools make careful work",
  },
  "forgot-password": {
    key: "rooftop",
    index: "Studio note",
    caption: "A clear way back in",
  },
};

export const AUTH_BADGE = "Muejam account";
export const AUTH_ERROR_SUMMARY = "Please check the form.";
export const AUTH_MIN_PASSWORD_LENGTH = 8;

export const AUTH_PREVIEW_NOTE =
  "Your credentials are sent only to the Muejam account service over HTTPS. Sessions use secure httpOnly cookies and are never stored in this browser.";

export const AUTH_NOTES = [
  "Every field is checked before the request is sent.",
  "Credentials travel over HTTPS to the Muejam account service.",
  "Sessions use secure httpOnly cookies and never appear in the address bar.",
] as const;

export const AUTH_ERRORS: Record<AuthErrorCode, string> = {
  email_required: "Enter your email address.",
  email_invalid: "That email address does not look complete. Try something like you@example.com.",
  email_too_long: "That email address is too long. Please use one under 254 characters.",
  password_required: "Enter your password.",
  password_too_short: "Use at least 8 characters for your password.",
  confirm_required: "Re-enter your password to confirm it.",
  confirm_mismatch: "Those passwords do not match yet. Try typing them again.",
};

export interface AuthFieldConfig {
  name: AuthField;
  type: "email" | "password";
  label: string;
  placeholder: string;
  autocomplete: string;
  inputMode?: "email";
  hint?: string;
}

export interface AuthModeCopy {
  mode: AuthMode;
  documentTitle: string;
  metaDescription: string;
  title: string;
  accent: string;
  lede: string;
  formKicker: string;
  fields: AuthFieldConfig[];
  submit: string;
  waitlistLead: string;
  waitlistCta: string;
  waitlistHref: string;
  linksLabel: string;
  switchLinks: { label: string; href: string }[];
  success: {
    title: string;
    body: string;
    reset: string;
  };
}

const EMAIL_FIELD: AuthFieldConfig = {
  name: "email",
  type: "email",
  label: "Email address",
  placeholder: "you@example.com",
  autocomplete: "email",
  inputMode: "email",
};

export const AUTH_COPY: Record<AuthMode, AuthModeCopy> = {
  "sign-in": {
    mode: "sign-in",
    documentTitle: "Sign in — Muejam Studio",
    metaDescription:
      "Sign in to your Muejam Studio account with your email and password. Sessions use secure httpOnly cookies.",
    title: "Pick up where you",
    accent: "left off.",
    lede: "Sign in with the email and password for your Muejam Studio account. Your session is kept in secure httpOnly cookies and your password is never stored in this browser.",
    formKicker: "Sign in",
    fields: [
      EMAIL_FIELD,
      {
        name: "password",
        type: "password",
        label: "Password",
        placeholder: "Your password",
        autocomplete: "current-password",
      },
    ],
    submit: "Sign in",
    waitlistLead: "Not ready for an account yet?",
    waitlistCta: "Join the early-access list instead",
    waitlistHref: "/early-access?plan=updates&from=sign-in",
    linksLabel: "Account help",
    switchLinks: [
      { label: "New here? Create an account", href: "/sign-up" },
      { label: "Forgot password?", href: "/forgot-password" },
    ],
    success: {
      title: "You are signed in.",
      body: "Your session is active in a secure httpOnly cookie. Continue to the studio to pick up your projects.",
      reset: "Back to the form",
    },
  },
  "sign-up": {
    mode: "sign-up",
    documentTitle: "Create account — Muejam Studio",
    metaDescription:
      "Create your Muejam Studio account with your email and password. Sessions use secure httpOnly cookies.",
    title: "Your cutting room",
    accent: "starts here.",
    lede: "Create your Muejam Studio account with your email and a password of at least 8 characters. Your session uses secure httpOnly cookies and your password is never stored in this browser.",
    formKicker: "Create account",
    fields: [
      EMAIL_FIELD,
      {
        name: "password",
        type: "password",
        label: "Password",
        placeholder: "At least 8 characters",
        autocomplete: "new-password",
        hint: "Use at least 8 characters.",
      },
      {
        name: "confirm",
        type: "password",
        label: "Confirm password",
        placeholder: "Type it once more",
        autocomplete: "new-password",
      },
    ],
    submit: "Create account",
    waitlistLead: "Want a seat when the doors open?",
    waitlistCta: "Join the early-access list",
    waitlistHref: "/early-access?plan=updates&from=sign-up",
    linksLabel: "Account help",
    switchLinks: [
      { label: "Already have an account? Sign in", href: "/sign-in" },
      { label: "Forgot password?", href: "/forgot-password" },
    ],
    success: {
      title: "Account created.",
      body: "Your session is active in a secure httpOnly cookie. Continue to the studio to start your first project.",
      reset: "Start over",
    },
  },
  "forgot-password": {
    mode: "forgot-password",
    documentTitle: "Reset password — Muejam Studio",
    metaDescription: "Request a secure password reset link for your Muejam Studio account.",
    title: "Reset it without",
    accent: "the runaround.",
    lede: "Enter the email address for your Muejam Studio account and we will send a secure password reset link if it matches.",
    formKicker: "Reset password",
    fields: [EMAIL_FIELD],
    submit: "Send reset link",
    waitlistLead: "Locked out before launch?",
    waitlistCta: "Join the early-access list instead",
    waitlistHref: "/early-access?plan=updates&from=forgot-password",
    linksLabel: "Account help",
    switchLinks: [
      { label: "Back to sign in", href: "/sign-in" },
      { label: "New here? Create an account", href: "/sign-up" },
    ],
    success: {
      title: "Check your inbox.",
      body: "If that email matches an account, a secure password reset link is on its way. Nothing was stored in this browser.",
      reset: "Use a different email",
    },
  },
};

export function isAuthMode(value: unknown): value is AuthMode {
  return typeof value === "string" && (AUTH_MODES as readonly string[]).includes(value);
}
