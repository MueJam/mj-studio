export interface NavMessages {
  readonly home: string;
  readonly pricing: string;
  readonly recipes: string;
  readonly docs: string;
  readonly about: string;
  readonly compare: string;
  readonly contact: string;
  readonly creators: string;
  readonly signIn: string;
  readonly signUp: string;
}

export interface AuthMessages {
  readonly login: string;
  readonly register: string;
  readonly forgotPassword: string;
}

export interface PageCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
}

export interface MarketingMessages {
  readonly about: PageCopy & { readonly missionTitle: string; readonly missionBody: string };
  readonly compare: PageCopy & { readonly tableCaption: string };
  readonly contact: PageCopy & {
    readonly emailLabel: string;
    readonly topicLabel: string;
    readonly messageLabel: string;
    readonly submitLabel: string;
    readonly sentNotice: string;
  };
  readonly docs: PageCopy & { readonly quickstartTitle: string; readonly apiTitle: string };
  readonly legal: PageCopy & { readonly updatedLabel: string; readonly summaryTitle: string };
  readonly tts: PageCopy & { readonly highlightTitle: string };
  readonly voiceCloning: PageCopy & { readonly consentTitle: string };
  readonly contentCreators: PageCopy & { readonly workflowTitle: string };
  readonly marketers: PageCopy & { readonly campaignTitle: string };
  readonly creatorsDirectory: PageCopy & { readonly viewProfileLabel: string };
  readonly creatorProfile: PageCopy & { readonly backToDirectory: string };
}

export interface CheckoutMessages {
  readonly eyebrow: string;
  readonly checkoutTitle: string;
  readonly checkoutDescription: string;
  readonly successTitle: string;
  readonly successDescription: string;
  readonly subscriptionTitle: string;
  readonly subscriptionDescription: string;
  readonly planLabel: string;
  readonly methodLabel: string;
  readonly paymobLabel: string;
  readonly centralPayLabel: string;
  readonly manualReceiptLabel: string;
  readonly walletLabel: string;
  readonly receiptRefLabel: string;
  readonly submitLabel: string;
  readonly backToBilling: string;
  readonly goToProjects: string;
}

export interface AdminPaymentsMessages {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly filterLabel: string;
  readonly statusAll: string;
  readonly statusPending: string;
  readonly statusManualReview: string;
  readonly statusApproved: string;
  readonly statusRejected: string;
  readonly tableCaption: string;
  readonly noteLabel: string;
  readonly approveLabel: string;
  readonly rejectLabel: string;
  readonly refreshLabel: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
  readonly forbiddenMessage: string;
  readonly loadErrorMessage: string;
  readonly reviewSuccessMessage: string;
}

export interface Messages {
  readonly brandName: string;
  readonly nav: NavMessages;
  readonly auth: AuthMessages;
  readonly marketing: MarketingMessages;
  readonly checkout: CheckoutMessages;
  readonly adminPayments: AdminPaymentsMessages;
}
