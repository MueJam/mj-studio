import { describe, expect, it, vi } from "vitest";
import {
  fetchBillingSnapshot,
  submitManualPayment,
  validateManualReceiptFile,
} from "../../src/modules/billing/billing-api";
import {
  assertPaymobRedirectUrl,
  BILLING_PRODUCTS,
  hasLivePaidSubscription,
  MAX_MANUAL_RECEIPT_JSON_RAW_BYTES,
  resolveProductKey,
} from "../../src/modules/billing/billing-catalog";

const TINY_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe("T-068 billing catalog, validation & JSON base64 manual upload", () => {
  it("resolves only own catalog SKUs and validates Paymob origins strictly", () => {
    expect(resolveProductKey("creator_monthly")).toBe("creator_monthly");
    expect(resolveProductKey("topup_200")).toBe("topup_200");
    expect(resolveProductKey("__proto__")).toBeNull();
    expect(resolveProductKey("toString")).toBeNull();
    expect(resolveProductKey("unknown_plan")).toBeNull();

    expect(assertPaymobRedirectUrl("https://accept.paymob.com/api/acceptance/iframes/123")).toBe(
      true,
    );
    expect(assertPaymobRedirectUrl("http://accept.paymob.com/test")).toBe(false);
    expect(assertPaymobRedirectUrl("https://accept.paymob.com@evil.com/pay")).toBe(false);
    expect(assertPaymobRedirectUrl("https://accept.paymob.com:8443/pay")).toBe(false);
    expect(assertPaymobRedirectUrl("https://evil.accept.paymob.com/pay")).toBe(false);
  });

  it("matches edge-api live paid subscription predicate and degrades partial failures", async () => {
    const now = Date.parse("2026-12-26T00:00:00Z");
    expect(hasLivePaidSubscription(null, now)).toBe(false);
    expect(
      hasLivePaidSubscription(
        {
          id: "s1",
          planTier: "creator",
          billingPeriod: "monthly",
          status: "active",
          amountCents: 49900,
          currency: "EGP",
          monthlyCreditGrant: 250,
          currentPeriodEnd: "2027-01-26T00:00:00Z",
        },
        now,
      ),
    ).toBe(true);
    expect(
      hasLivePaidSubscription(
        {
          id: "s2",
          planTier: "creator",
          billingPeriod: "monthly",
          status: "active",
          amountCents: 49900,
          currency: "EGP",
          monthlyCreditGrant: 250,
          currentPeriodEnd: "2026-12-20T00:00:00Z",
        },
        now,
      ),
    ).toBe(false);

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("shared-wallet")) {
        return Response.json({
          available: 320,
          reserved: 20,
          currency: "EGP",
          planTier: "creator",
        });
      }
      return new Response("{}", { status: 503 });
    });
    const snap = await fetchBillingSnapshot(mockFetch as unknown as typeof fetch);
    expect(snap.wallet?.available).toBe(320);
    expect(snap.limits).toBeNull();
    expect(snap.payments).toBeNull();
    expect(snap.subscriptionOk).toBe(false);
  });

  it("sends Arabic referenceNote inside JSON base64 payload and blocks topup_200", async () => {
    expect(validateManualReceiptFile({ type: "image/jpeg", size: 100 })).toEqual({
      ok: false,
      reason: "invalid_type",
    });
    expect(
      validateManualReceiptFile({ type: "image/png", size: MAX_MANUAL_RECEIPT_JSON_RAW_BYTES + 1 }),
    ).toEqual({ ok: false, reason: "too_large" });

    const pngFile = new File([TINY_PNG], "receipt.png", { type: "image/png" });
    const rejected = await submitManualPayment({
      product: BILLING_PRODUCTS.topup_200,
      file: pngFile,
      referenceNote: "شحن",
    });
    expect(rejected).toEqual({ ok: false, status: 400, reason: "topup_not_supported" });

    let capturedInit: RequestInit | undefined;
    const mockFetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      capturedInit = init;
      return Response.json({ ok: true }, { status: 201 });
    });
    const ok = await submitManualPayment(
      {
        product: BILLING_PRODUCTS.creator_monthly,
        file: pngFile,
        referenceNote: "تحويل بنكي رقم ١٢٣٤٥ من بنك مصر",
      },
      mockFetch as unknown as typeof fetch,
    );
    expect(ok).toEqual({ ok: true, status: 201 });
    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-reference-note"]).toBeUndefined();
    const sent = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
    expect(sent.planTier).toBe("creator");
    expect(sent.billingPeriod).toBe("monthly");
    expect(sent.amountCents).toBe(49_900);
    expect(sent.referenceNote).toBe("تحويل بنكي رقم ١٢٣٤٥ من بنك مصر");
    expect(typeof sent.receiptBase64).toBe("string");
  });
});
