import { describe, expect, it } from "vitest";
import { mapPaymobEventToSettlement } from "../../../src/routes/billing";
import { TEST_USER_ID } from "../../security/helpers";
import { buildPaymobTxObj } from "./helpers";

describe("Paymob callback event mapping", () => {
  it("maps paid TRANSACTION callbacks with zero PAN/PII metadata", () => {
    const mapped = mapPaymobEventToSettlement({
      type: "TRANSACTION",
      obj: buildPaymobTxObj(),
    });
    expect(mapped.kind).toBe("settle");
    if (mapped.kind !== "settle") return;
    expect(mapped.input.provider).toBe("paymob");
    expect(mapped.input.providerTxId).toBe("550011");
    expect(mapped.input.userId).toBe(TEST_USER_ID);
    expect(mapped.input.expectedCurrency).toBe("EGP");
    expect(mapped.input.actualCurrency).toBe("EGP");
    expect(mapped.input.expectedAmountCents).toBe(25_000);
    expect(mapped.input.creditGrant).toBe(200);
    const metaJson = JSON.stringify(mapped.input.metadata ?? {});
    expect(metaJson).not.toContain("2346");
    expect(metaJson).not.toContain("pan");
  });

  it("maps refunded transactions to eventKind=refund and ignores pending/failed events", () => {
    const refund = mapPaymobEventToSettlement({
      type: "TRANSACTION",
      obj: buildPaymobTxObj({ is_refunded: true }),
    });
    expect(refund.kind).toBe("settle");
    if (refund.kind === "settle") {
      expect(refund.input.eventKind).toBe("refund");
      expect(refund.input.providerTxId).toBe("refund:550011");
    }
    expect(
      mapPaymobEventToSettlement({
        type: "TRANSACTION",
        obj: buildPaymobTxObj({ pending: true }),
      }).kind,
    ).toBe("ignore");
    expect(
      mapPaymobEventToSettlement({
        type: "TRANSACTION",
        obj: buildPaymobTxObj({ success: false, error_occured: true }),
      }).kind,
    ).toBe("ignore");
  });
});
