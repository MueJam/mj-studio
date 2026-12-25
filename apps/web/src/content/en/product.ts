import type { AuthCopy, SeoDictionary, WorkspaceCopy } from "../../lib/i18n/types";

export const EN_AUTH: AuthCopy = {
  signInTitle: "Sign in to Muejam Studio",
  signInLead:
    "Use your verified email and password to manage Recipes, Brand Kits, and account records.",
  signUpTitle: "Create your account",
  signUpLead: "Verify your email after signing up to unlock account-backed Recipes and Brand Kits.",
  forgotTitle: "Reset your password",
  forgotLead:
    "Enter your account email and we will send a password reset link if an account exists.",
  resetTitle: "Choose a new password",
  resetLead: "Enter a new password of at least 10 characters to complete your reset.",
  verifyTitle: "Verify your email",
  verifyLead: "Check your inbox for the verification message to activate your account.",
  emailLabel: "Email address",
  passwordLabel: "Password",
  displayNameLabel: "Display name",
  submitSignIn: "Sign in",
  submitSignUp: "Create account",
  submitForgot: "Send reset link",
  submitReset: "Update password",
  verificationSentNotice: "Check your email inbox to confirm your address before signing in.",
  invalidCredentialsError: "Invalid email or password. Please check your details and try again.",
};

export const EN_WORKSPACE: WorkspaceCopy = {
  shellNavLabel: "Workspace navigation",
  projectsTitle: "Projects",
  projectsBetaNote:
    "Cloud project listing and creation are in Beta and require configured PostgreSQL and Hasura access.",
  newProjectTitle: "New project",
  brandKitsTitle: "Brand Kits",
  brandKitsHint: "Upload PNG or WebP logos up to 256 KiB per Brand Kit.",
  billingTitle: "Billing & usage",
  billingReadOnlyNote: "View your balance, plan record, and ledger history in read-only mode.",
  settingsProfileTitle: "Profile settings",
  settingsSecurityTitle: "Security settings",
  avatarBetaNote: "Avatar upload API is available in Beta.",
  mfaBetaNote: "TOTP MFA enrollment is available in Beta when server encryption is configured.",
  signOutLabel: "Sign out",
};

export const EN_SEO: SeoDictionary = {
  titleTemplate: "%s · Muejam Studio",
  siteName: "Muejam Studio",
  home: {
    title: "Muejam Studio — Local-first browser video editor",
    description:
      "Cut timelines, run manual transcript JSON rough cuts, apply starter Editing Recipes, and keep raw footage inside desktop Chrome or Edge.",
    ogAlt: "Muejam Studio Cairo Print editorial preview card",
  },
  edit: {
    title: "Edit",
    description:
      "Frame-exact local timeline mutations, visual diff review, manual transcript JSON rough cuts, aspect preview, and WAV audio export.",
    ogAlt: "Muejam Studio Edit workspace overview",
  },
  agencies: {
    title: "For Agencies",
    description:
      "Standardize client workflows with local editing, account Brand Kits with PNG or WebP logos, Editing Recipes, and .muejam.json handoffs.",
    ogAlt: "Muejam Studio agency workflows card",
  },
  pricing: {
    title: "Pricing",
    description:
      "Current EGP server catalogue for Muejam Studio alongside free local editing in desktop Chrome or Edge.",
    ogAlt: "Muejam Studio EGP pricing overview",
  },
  recipes: {
    title: "Editing Recipes",
    description:
      "Explore three starter Editing Recipes built into Muejam Studio: Founder Explainer, Fast Shorts, and Editorial.",
    ogAlt: "Muejam Studio starter Editing Recipes card",
  },
  docs: {
    title: "Documentation",
    description:
      "Guides for supported desktop browsers, OPFS local projects, .muejam.json backups, transcript JSON rough cuts, Recipes, and WAV export.",
    ogAlt: "Muejam Studio documentation overview",
  },
  about: {
    title: "About",
    description:
      "Built in Cairo: local-first browser editing with honest capability scope and native Arabic and English support.",
    ogAlt: "About Muejam Studio",
  },
  authTitle: "Account",
  workspaceTitle: "Workspace",
  adminTitle: "Admin",
  studioTitle: "Studio",
};
