import type { BillingPeriod, CreditEventKind } from "@muejam/db";
import { parseAppOrigin } from "../../auth/config";
import { containsControlCharacter } from "../../auth/crypto";

export const STRIPE_WEBHOOK_TOLERANCE_SEC = 300;
export type CheckoutMode = "payment" | "subscription";

export interface BillingProduct {
  readonly productKey: string;
  readonly eventKind: Exclude<CreditEventKind, "refund">;
  readonly mode: CheckoutMode;
  readonly amountCents: number;
  readonly currency: "USD";
  readonly billingPeriod: BillingPeriod;
  readonly creditGrant: number;
  readonly displayName: string;
  readonly requiresPaidSubscription: boolean;
}

const catalog = {
  topup_200: {
    productKey: "topup_200",
    eventKind: "topup_pack",
    mode: "payment",
    amountCents: 1200,
    currency: "USD",
    billingPeriod: "monthly",
    creditGrant: 200,
    displayName: "200 AI Credits Top-Up",
    requiresPaidSubscription: true,
  },
  creator_monthly: {
    productKey: "creator_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 1900,
    currency: "USD",
    billingPeriod: "monthly",
    creditGrant: 250,
    displayName: "Muejam Creator Monthly",
    requiresPaidSubscription: false,
  },
  creator_annual: {
    productKey: "creator_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 18000,
    currency: "USD",
    billingPeriod: "annual",
    creditGrant: 250,
    displayName: "Muejam Creator Annual",
    requiresPaidSubscription: false,
  },
  pro_monthly: {
    productKey: "pro_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 3900,
    currency: "USD",
    billingPeriod: "monthly",
    creditGrant: 750,
    displayName: "Muejam Pro Monthly",
    requiresPaidSubscription: false,
  },
  pro_annual: {
    productKey: "pro_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 34800,
    currency: "USD",
    billingPeriod: "annual",
    creditGrant: 750,
    displayName: "Muejam Pro Annual",
    requiresPaidSubscription: false,
  },
  studio_monthly: {
    productKey: "studio_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 7900,
    currency: "USD",
    billingPeriod: "monthly",
    creditGrant: 1800,
    displayName: "Muejam Studio Monthly",
    requiresPaidSubscription: false,
  },
  studio_annual: {
    productKey: "studio_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 70800,
    currency: "USD",
    billingPeriod: "annual",
    creditGrant: 1800,
    displayName: "Muejam Studio Annual",
    requiresPaidSubscription: false,
  },
} as const satisfies Record<string, BillingProduct>;

export const BILLING_PRODUCTS = Object.freeze(catalog);

export function getBillingProduct(productKey: string): BillingProduct | null {
  if (!Object.hasOwn(BILLING_PRODUCTS, productKey)) return null;
  return (BILLING_PRODUCTS as Readonly<Record<string, BillingProduct>>)[productKey] ?? null;
}

export interface BillingConfig {
  readonly appOrigin: string;
  readonly stripeSecretKey: string;
  readonly stripeWebhookSecret: string;
  readonly webhookToleranceSec: number;
}

export class BillingConfigError extends Error {
  readonly variableName: string;

  constructor(message: string, variableName: string) {
    super(message);
    this.name = "BillingConfigError";
    this.variableName = variableName;
  }
}

export function loadBillingConfig(env: Record<string, string | undefined>): BillingConfig {
  const appOrigin = parseAppOrigin(readRequiredEnv(env, "APP_ORIGIN"));
  return {
    appOrigin,
    stripeSecretKey: readSecretEnv(env, "STRIPE_SECRET_KEY"),
    stripeWebhookSecret: readSecretEnv(env, "STRIPE_WEBHOOK_SECRET"),
    webhookToleranceSec: STRIPE_WEBHOOK_TOLERANCE_SEC,
  };
}

function readRequiredEnv(env: Record<string, string | undefined>, name: string): string {
  const value = env[name];
  if (value === undefined || value.trim().length === 0) {
    throw new BillingConfigError(`${name} is required.`, name);
  }
  return value;
}

function readSecretEnv(env: Record<string, string | undefined>, name: string): string {
  const value = readRequiredEnv(env, name).trim();
  if (value.length > 512 || containsControlCharacter(value) || /\s/.test(value)) {
    throw new BillingConfigError(`${name} is malformed.`, name);
  }
  return value;
}
