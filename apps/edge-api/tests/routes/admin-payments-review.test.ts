import { describe, expect, it } from "vitest";
import { getWalletAndLedgerSum } from "../../../../packages/db/tests/ledger/helpers";
import type { ManualPaymentSessionRecord } from "../../src/routes/billing/manual-payments";
import { toBase64 } from "../security/helpers";
import { authedJson, buildHarness } from "./admin-payments-helpers";
import { buildValidPng, buildValidVp8Webp } from "./brand-kits/helpers";

describe("Manual payment upload & RBAC+MFA admin review routes", () => {
  it("accepts valid PNG/WebP receipts and rejects SVG, spoofed PNG, and wrong amounts", async () => {
    const h = await buildHarness();
    const pngB64 = toBase64(buildValidPng(8, 8));
    const webpB64 = toBase64(buildValidVp8Webp(16, 16));
    const svgB64 = toBase64(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"));

    const okPng = await h.app.fetch(
      authedJson("/api/payments/manual", "POST", h.cookieA, {
        planTier: "pro",
        billingPeriod: "monthly",
        amountCents: 99_900,
        currency: "EGP",
        referenceNote: "Instapay #1234",
        receiptBase64: pngB64,
        receiptMimeType: "image/png",
      }),
    );
    expect(okPng.status).toBe(201);
    const createdPng = (await okPng.json()) as { session: ManualPaymentSessionRecord };
    expect(createdPng.session.receiptR2Key).toBe(
      `manual-receipts/${h.userA.userId}/${createdPng.session.id}.png`,
    );
    expect(h.storage.objects.has(createdPng.session.receiptR2Key)).toBe(true);

    const okWebp = await h.app.fetch(
      authedJson("/api/payments/manual", "POST", h.cookieA, {
        planTier: "creator",
        billingPeriod: "monthly",
        amountCents: 49_900,
        currency: "EGP",
        referenceNote: "Vodafone Cash",
        receiptBase64: webpB64,
        receiptMimeType: "image/webp",
      }),
    );
    expect(okWebp.status).toBe(201);

    const svgRejected = await h.app.fetch(
      authedJson("/api/payments/manual", "POST", h.cookieA, {
        planTier: "pro",
        billingPeriod: "monthly",
        amountCents: 99_900,
        currency: "EGP",
        referenceNote: "xss",
        receiptBase64: svgB64,
        receiptMimeType: "image/svg+xml",
      }),
    );
    expect(svgRejected.status).toBe(415);

    const spoofedPng = await h.app.fetch(
      authedJson("/api/payments/manual", "POST", h.cookieA, {
        planTier: "pro",
        billingPeriod: "monthly",
        amountCents: 99_900,
        currency: "EGP",
        referenceNote: "spoof",
        receiptBase64: svgB64,
        receiptMimeType: "image/png",
      }),
    );
    expect(spoofedPng.status).toBe(400);

    const wrongAmount = await h.app.fetch(
      authedJson("/api/payments/manual", "POST", h.cookieA, {
        planTier: "pro",
        billingPeriod: "monthly",
        amountCents: 100,
        currency: "EGP",
        referenceNote: "tampered",
        receiptBase64: pngB64,
        receiptMimeType: "image/png",
      }),
    );
    expect(wrongAmount.status).toBe(400);
  });

  it("enforces fail-closed RBAC + MFA, settles on approve, blocks 409 re-review, and audits reject", async () => {
    const h = await buildHarness();
    const pngB64 = toBase64(buildValidPng(4, 4));
    const submit = async (ref: string) => {
      const r = await h.app.fetch(
        authedJson("/api/payments/manual", "POST", h.cookieA, {
          planTier: "pro",
          billingPeriod: "monthly",
          amountCents: 99_900,
          currency: "EGP",
          referenceNote: ref,
          receiptBase64: pngB64,
          receiptMimeType: "image/png",
        }),
      );
      return ((await r.json()) as { session: ManualPaymentSessionRecord }).session;
    };
    const s1 = await submit("ref-approve");
    const s2 = await submit("ref-reject");

    // Non-admin -> 403, admin without MFA -> 403, revoked admin -> 403.
    expect((await h.app.fetch(authedJson("/api/admin/payments", "GET", h.cookieA))).status).toBe(
      403,
    );
    expect(
      (await h.app.fetch(authedJson("/api/admin/payments", "GET", h.adminNoMfaCookie))).status,
    ).toBe(403);
    expect(
      (await h.app.fetch(authedJson("/api/admin/payments", "GET", h.revokedCookie))).status,
    ).toBe(403);
    expect(
      (
        await h.app.fetch(
          authedJson(`/api/admin/payments/${s1.id}/review`, "POST", h.adminNoMfaCookie, {
            decision: "approve",
          }),
        )
      ).status,
    ).toBe(403);

    // Admin with MFA lists pending sessions.
    const listRes = await h.app.fetch(
      authedJson("/api/admin/payments?status=pending&limit=10", "GET", h.adminMfaCookie),
    );
    expect(listRes.status).toBe(200);
    expect(
      ((await listRes.json()) as { sessions: ManualPaymentSessionRecord[] }).sessions,
    ).toHaveLength(2);

    // Approve settles via PL/pgSQL settle_billing_webhook and writes admin_audit_log.
    const approveRes = await h.app.fetch(
      authedJson(`/api/admin/payments/${s1.id}/review`, "POST", h.adminMfaCookie, {
        decision: "approve",
        reviewNote: "Verified bank transfer",
      }),
    );
    expect(approveRes.status).toBe(200);
    expect(await getWalletAndLedgerSum(h.dbCtx, h.userA.userId)).toEqual({
      available: 750,
      reserved: 0,
      ledgerSum: 750,
    });
    expect(h.auditRows).toHaveLength(1);
    expect(h.auditRows[0]).toMatchObject({
      actorUserId: h.admin.userId,
      action: "manual_payment_approved",
      targetId: s1.id,
    });

    // Re-review returns 409 already_reviewed.
    const reReview = await h.app.fetch(
      authedJson(`/api/admin/payments/${s1.id}/review`, "POST", h.adminMfaCookie, {
        decision: "approve",
      }),
    );
    expect(reReview.status).toBe(409);

    // Reject marks rejected + writes audit log WITHOUT crediting wallet.
    const rejectRes = await h.app.fetch(
      authedJson(`/api/admin/payments/${s2.id}/review`, "POST", h.adminMfaCookie, {
        decision: "reject",
        reviewNote: "Unreadable receipt",
      }),
    );
    expect(rejectRes.status).toBe(200);
    expect(
      ((await rejectRes.json()) as { session: ManualPaymentSessionRecord }).session.status,
    ).toBe("rejected");
    expect((await getWalletAndLedgerSum(h.dbCtx, h.userA.userId)).available).toBe(750);
    expect(h.auditRows).toHaveLength(2);
    expect(h.auditRows[1]).toMatchObject({
      actorUserId: h.admin.userId,
      action: "manual_payment_rejected",
      targetId: s2.id,
    });
  });
});
