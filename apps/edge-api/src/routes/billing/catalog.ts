import type { BillingPeriod, CreditEventKind } from "@muejam/db";
import { parseAppOrigin } from "../../auth/config";
import { containsControlCharacter } from "../../auth/crypto";

export type CheckoutMode = "payment" | "subscription";
export type PaymentMethod = "card" | "wallet";

export interface BillingProduct {
  readonly productKey: string;
  readonly eventKind: Exclude<CreditEventKind, "refund">;
  readonly mode: CheckoutMode;
  /** Server-authoritative price in piasters (1 EGP = 100 piasters). */
  readonly amountCents: number;
  readonly currency: "EGP";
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
    amountCents: 25_000,
    currency: "EGP",
    billingPeriod: "monthly",
    creditGrant: 200,
    displayName: "200 AI Credits Top-Up",
    requiresPaidSubscription: true,
  },
  creator_monthly: {
    productKey: "creator_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 49_900,
    currency: "EGP",
    billingPeriod: "monthly",
    creditGrant: 250,
    displayName: "Muejam Creator Monthly",
    requiresPaidSubscription: false,
  },
  creator_annual: {
    productKey: "creator_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 499_000,
    currency: "EGP",
    billingPeriod: "annual",
    creditGrant: 250,
    displayName: "Muejam Creator Annual",
    requiresPaidSubscription: false,
  },
  pro_monthly: {
    productKey: "pro_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 99_900,
    currency: "EGP",
    billingPeriod: "monthly",
    creditGrant: 750,
    displayName: "Muejam Pro Monthly",
    requiresPaidSubscription: false,
  },
  pro_annual: {
    productKey: "pro_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 999_000,
    currency: "EGP",
    billingPeriod: "annual",
    creditGrant: 750,
    displayName: "Muejam Pro Annual",
    requiresPaidSubscription: false,
  },
  studio_monthly: {
    productKey: "studio_monthly",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 199_900,
    currency: "EGP",
    billingPeriod: "monthly",
    creditGrant: 1800,
    displayName: "Muejam Studio Monthly",
    requiresPaidSubscription: false,
  },
  studio_annual: {
    productKey: "studio_annual",
    eventKind: "subscription_grant",
    mode: "subscription",
    amountCents: 1_999_000,
    currency: "EGP",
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
  readonly paymobApiKey: string;
  readonly paymobHmacSecret: string;
  readonly paymobIntegrationId: number;
  readonly paymobWalletIntegrationId: number;
  readonly paymobIframeId: string;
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
    paymobApiKey: readSecretEnv(env, "PAYMOB_API_KEY"),
    paymobHmacSecret: readSecretEnv(env, "PAYMOB_HMAC_SECRET"),
    paymobIntegrationId: readPositiveIntEnv(env, "PAYMOB_INTEGRATION_ID"),
    paymobWalletIntegrationId: readPositiveIntEnv(env, "PAYMOB_WALLET_INTEGRATION_ID"),
    paymobIframeId: readIframeIdEnv(env, "PAYMOB_IFRAME_ID"),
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

function readPositiveIntEnv(env: Record<string, string | undefined>, name: string): number {
  const raw = readRequiredEnv(env, name).trim();
  if (!/^\d+$/.test(raw)) {
    throw new BillingConfigError(`${name} must be a positive integer.`, name);
  }
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw new BillingConfigError(`${name} must be a positive integer.`, name);
  }
  return num;
}

function readIframeIdEnv(env: Record<string, string | undefined>, name: string): string {
  const raw = readRequiredEnv(env, name).trim();
  if (!/^\d{1,12}$/.test(raw)) {
    throw new BillingConfigError(`${name} must be a numeric Paymob iframe ID.`, name);
  }
  return raw;
}
