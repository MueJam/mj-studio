export const WAITLIST_INTENTS = ["founder", "agency", "updates"] as const;
export type WaitlistIntent = (typeof WAITLIST_INTENTS)[number];

export const WAITLIST_ROLES = ["", "solo", "editor", "agency", "exploring"] as const;
export type WaitlistRole = (typeof WAITLIST_ROLES)[number];

export const WAITLIST_STORAGE_KEY = "muejam:waitlist-preview";

export const WAITLIST_COPY = {
  title: "Save your spot.",
  body: "No card needed today. Tell us where to send your invitation and what you are hoping to do first.",
  previewNotice: "Preview build: this form saves only in this browser. Nothing is sent.",
  fields: {
    email: {
      label: "Email address",
      placeholder: "you@example.com",
      autocomplete: "email",
    },
    role: {
      label: "I publish as",
      options: [
        { value: "", label: "Choose one (optional)" },
        { value: "solo", label: "A solo creator" },
        { value: "editor", label: "An editor for clients" },
        { value: "agency", label: "An agency or team" },
        { value: "exploring", label: "Just exploring" },
      ],
    },
    intent: {
      legend: "I am here for",
      options: [
        {
          value: "founder",
          label: "Founding Creator Pass",
          detail: "$99 for year one · done-with-you rough cut",
        },
        {
          value: "agency",
          label: "Agency Pilot",
          detail: "$299 founder-led pilot for client work",
        },
        {
          value: "updates",
          label: "Launch updates",
          detail: "Hear when early access opens",
        },
      ],
    },
    note: {
      toggle: "Add a note (optional)",
      hide: "Hide note",
      label: "What are you editing this week?",
      placeholder: "A weekly podcast, client launch films, Shorts…",
      hint: "Optional. Up to 400 characters.",
    },
    honeypot: {
      label: "Leave this field empty",
    },
  },
  interestTemplate: "Your interest: {interest}",
  submit: "Save my spot",
  submitting: "Saving your spot…",
  privacyNote: "We only email about Muejam early access. Unsubscribe at any time.",
  success: {
    title: "You're on the list.",
    liveBody:
      "Your spot is saved. We will email you when your batch opens, with next steps and no payment taken yet.",
    previewBody:
      "This was a preview submission. Nothing was sent and nothing left this browser. When the waitlist opens for real, your spot will be saved here.",
    previewBadge: "Preview mode — not sent",
    liveBadge: "Request received",
    reset: "Use a different email",
  },
  errors: {
    summaryTitle: "Please check the form.",
    email_required: "Enter your email address so we know where to send your invitation.",
    email_invalid: "That email address does not look complete. Try something like you@example.com.",
    email_too_long: "That email address is too long. Please use one under 254 characters.",
    note_too_long: "Please keep your note under 400 characters.",
    role_invalid: "Choose one of the options from the list.",
    intent_invalid: "Choose what you are here for.",
    rate_limited: "Too many requests just now. Please wait a moment and try again.",
    server_error: "We could not save your spot just now. Please try again in a moment.",
    request_failed: "Something went wrong on our side. Please try again.",
    timeout: "That took too long. Check your connection and try again.",
    network_error: "We could not connect just now. Check your connection and try again.",
    validation: "Please fix the highlighted field and try again.",
  },
} as const;
