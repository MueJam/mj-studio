import type { PlanId, StarterRecipeId } from "../../content/shared/catalog";

export interface GlossaryTerms {
  readonly editVerb: string;
  readonly editNoun: string;
  readonly speakVerb: string;
  readonly speakNoun: string;
  readonly enhanceVerb: string;
  readonly enhanceNoun: string;
  readonly publishVerb: string;
  readonly publishNoun: string;
  readonly localFirst: string;
}

export interface LocalizedFaq {
  readonly question: string;
  readonly answer: string;
}

export interface LocalizedRecipe {
  readonly id: StarterRecipeId;
  readonly name: string;
  readonly summary: string;
  readonly description: string;
  readonly bestFor: string;
  readonly pace: string;
  readonly captionStyle: string;
  readonly artAlt: string;
  readonly plateCaption: string;
  readonly steps: readonly string[];
}

export interface LocalizedPlan {
  readonly id: PlanId;
  readonly name: string;
  readonly tagline: string;
  readonly features: readonly string[];
  readonly ctaLabel: string;
  readonly badge?: string;
}

export interface LocalizedTopUp {
  readonly name: string;
  readonly description: string;
  readonly eligibilityNote: string;
}

export interface SeoEntry {
  readonly title: string;
  readonly description: string;
  readonly ogAlt: string;
}

export interface NavGroup {
  readonly title: string;
  readonly links: readonly { readonly label: string; readonly href: string }[];
}

export interface CommonCopy {
  readonly brand: string;
  readonly skipToContent: string;
  readonly switchLocaleLabel: string;
  readonly switchLocaleShort: string;
  readonly liveBadge: string;
  readonly betaBadge: string;
  readonly loading: string;
  readonly retry: string;
  readonly backHome: string;
  readonly openStudio: string;
  readonly browserScopeNote: string;
  readonly copyrightTemplate: string;
}

export interface NavCopy {
  readonly primaryLabel: string;
  readonly footerLabel: string;
  readonly home: string;
  readonly edit: string;
  readonly agencies: string;
  readonly recipes: string;
  readonly pricing: string;
  readonly docs: string;
  readonly about: string;
  readonly signIn: string;
  readonly createAccount: string;
  readonly footerGroups: readonly NavGroup[];
}

export interface ManifestCopy {
  readonly name: string;
  readonly shortName: string;
  readonly description: string;
}

export interface SystemCopy {
  readonly notFoundTitle: string;
  readonly notFoundBody: string;
  readonly methodNotAllowedTitle: string;
  readonly methodNotAllowedBody: string;
  readonly errorTitle: string;
  readonly errorBody: string;
  readonly globalErrorTitle: string;
  readonly globalErrorBody: string;
  readonly offlineTitle: string;
  readonly offlineBody: string;
  readonly forbiddenTitle: string;
  readonly forbiddenBody: string;
}

export interface HomeCopy {
  readonly heading: string;
  readonly lead: string;
  readonly primaryCta: string;
  readonly secondaryCta: string;
  readonly browserNote: string;
  readonly proofHeading: string;
  readonly proofItems: readonly { readonly title: string; readonly body: string }[];
  readonly recipesHeading: string;
  readonly recipesLead: string;
  readonly viewAllRecipes: string;
  readonly faqHeading: string;
  readonly faqs: readonly LocalizedFaq[];
}

export interface EditPageCopy {
  readonly heading: string;
  readonly lead: string;
  readonly ctaLabel: string;
  readonly capabilitiesHeading: string;
  readonly capabilities: readonly { readonly title: string; readonly body: string }[];
  readonly scopeTitle: string;
  readonly scopeBody: string;
}

export interface AgenciesPageCopy {
  readonly heading: string;
  readonly lead: string;
  readonly ctaLabel: string;
  readonly workflowHeading: string;
  readonly workflowSteps: readonly { readonly title: string; readonly body: string }[];
  readonly handoffNote: string;
}

export interface AboutPageCopy {
  readonly heading: string;
  readonly lead: string;
  readonly principlesHeading: string;
  readonly principles: readonly { readonly title: string; readonly body: string }[];
}

export interface DocsPageCopy {
  readonly heading: string;
  readonly lead: string;
  readonly sections: readonly {
    readonly id: string;
    readonly title: string;
    readonly body: string;
  }[];
}

export interface PricingCopy {
  readonly heading: string;
  readonly lead: string;
  readonly monthlyLabel: string;
  readonly annualLabel: string;
  readonly perMonthLabel: string;
  readonly perYearLabel: string;
  readonly annualSavingsTemplate: string;
  readonly creditsTemplate: string;
  readonly gateNoticeTitle: string;
  readonly gateNoticeBody: string;
  readonly topUpHeading: string;
  readonly topUp: LocalizedTopUp;
  readonly plans: readonly LocalizedPlan[];
  readonly faqHeading: string;
  readonly faqs: readonly LocalizedFaq[];
}

export interface RecipesCopy {
  readonly heading: string;
  readonly lead: string;
  readonly openInStudioLabel: string;
  readonly bestForLabel: string;
  readonly paceLabel: string;
  readonly captionStyleLabel: string;
  readonly stepsHeading: string;
  readonly backToRecipes: string;
  readonly items: readonly LocalizedRecipe[];
}

export interface AuthCopy {
  readonly signInTitle: string;
  readonly signInLead: string;
  readonly signUpTitle: string;
  readonly signUpLead: string;
  readonly forgotTitle: string;
  readonly forgotLead: string;
  readonly resetTitle: string;
  readonly resetLead: string;
  readonly verifyTitle: string;
  readonly verifyLead: string;
  readonly emailLabel: string;
  readonly passwordLabel: string;
  readonly displayNameLabel: string;
  readonly submitSignIn: string;
  readonly submitSignUp: string;
  readonly submitForgot: string;
  readonly submitReset: string;
  readonly verificationSentNotice: string;
  readonly invalidCredentialsError: string;
}

export interface WorkspaceCopy {
  readonly shellNavLabel: string;
  readonly projectsTitle: string;
  readonly projectsBetaNote: string;
  readonly newProjectTitle: string;
  readonly brandKitsTitle: string;
  readonly brandKitsHint: string;
  readonly billingTitle: string;
  readonly billingReadOnlyNote: string;
  readonly settingsProfileTitle: string;
  readonly settingsSecurityTitle: string;
  readonly avatarBetaNote: string;
  readonly mfaBetaNote: string;
  readonly signOutLabel: string;
}

export interface SeoDictionary {
  readonly titleTemplate: string;
  readonly siteName: string;
  readonly home: SeoEntry;
  readonly edit: SeoEntry;
  readonly agencies: SeoEntry;
  readonly pricing: SeoEntry;
  readonly recipes: SeoEntry;
  readonly docs: SeoEntry;
  readonly about: SeoEntry;
  readonly authTitle: string;
  readonly workspaceTitle: string;
  readonly adminTitle: string;
  readonly studioTitle: string;
}

export interface SiteDictionary {
  readonly common: CommonCopy;
  readonly glossary: GlossaryTerms;
  readonly nav: NavCopy;
  readonly manifest: ManifestCopy;
  readonly system: SystemCopy;
  readonly home: HomeCopy;
  readonly edit: EditPageCopy;
  readonly agencies: AgenciesPageCopy;
  readonly about: AboutPageCopy;
  readonly docs: DocsPageCopy;
  readonly pricing: PricingCopy;
  readonly recipes: RecipesCopy;
  readonly auth: AuthCopy;
  readonly workspace: WorkspaceCopy;
  readonly seo: SeoDictionary;
}

export type DictionaryNamespace = keyof SiteDictionary;
