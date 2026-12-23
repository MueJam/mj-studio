export type BillingPeriod = "monthly" | "annual";
export type SettleAction = "settle" | "release";
export type CreditEventKind = "subscription_grant" | "topup_pack" | "refund";

export class LedgerValidationError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = "LedgerValidationError";
  }
}

export interface ReserveCreditsInput {
  readonly userId: string;
  readonly jobId: string;
  readonly credits: number;
}

export interface SettleOrReleaseInput {
  readonly userId: string;
  readonly jobId: string;
  readonly action: SettleAction;
  readonly actualCredits?: number;
}

export interface SettleBillingWebhookInput {
  readonly userId: string;
  readonly provider: string;
  readonly providerTxId: string;
  readonly eventKind: CreditEventKind;
  readonly expectedAmountCents: number;
  readonly actualAmountCents: number;
  readonly expectedCurrency: string;
  readonly actualCurrency: string;
  readonly expectedPeriod: BillingPeriod;
  readonly actualPeriod: BillingPeriod;
  readonly creditGrant: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface WalletMutationResult {
  readonly ok: boolean;
  readonly reason: string;
  readonly ledgerId: string | null;
  readonly availableAfter: number;
  readonly reservedAfter: number;
  readonly idempotentReplay: boolean;
}

export interface WebhookSettlementResult {
  readonly ok: boolean;
  readonly reason: string;
  readonly ledgerId: string | null;
  readonly availableAfter: number;
  readonly creditsApplied: number;
  readonly idempotentReplay: boolean;
}
