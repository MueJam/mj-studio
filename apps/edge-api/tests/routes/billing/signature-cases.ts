import { describe, expect, it } from "vitest";
import {
  buildPaymobHmacPreimage,
  PAYMOB_HMAC_FIELD_ORDER,
  verifyPaymobHmacSignature,
} from "../../../src/routes/billing";
import { buildPaymobTxObj, signPaymobObject } from "./helpers";

describe("Paymob HMAC-SHA512 webhook signature verification", () => {
  it("locks the exact 20-field Paymob concatenation order including error_occured", () => {
    expect(PAYMOB_HMAC_FIELD_ORDER).toHaveLength(20);
    expect(PAYMOB_HMAC_FIELD_ORDER).toContain("error_occured");
    expect(PAYMOB_HMAC_FIELD_ORDER[0]).toBe("amount_cents");
    expect(PAYMOB_HMAC_FIELD_ORDER[19]).toBe("success");
    const preimage = buildPaymobHmacPreimage(buildPaymobTxObj());
    expect(preimage).toContain("25000");
    expect(preimage).toContain("EGP");
    expect(preimage).toContain("998877");
    expect(preimage).toContain("MasterCard");
    expect(preimage.endsWith("true")).toBe(true);
  });

  it("accepts valid 128-hex HMAC-SHA512 signatures case-insensitively", async () => {
    const obj = buildPaymobTxObj();
    const secret = "pm_test_secret_vector";
    const valid = await signPaymobObject(secret, obj);
    expect(valid).toHaveLength(128);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: valid, secret })).toBe(true);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: valid.toUpperCase(), secret })).toBe(
      true,
    );
  });

  it("rejects tampered fields, wrong secrets, missing or malformed HMACs", async () => {
    const obj = buildPaymobTxObj();
    const secret = "pm_test_secret_vector";
    const valid = await signPaymobObject(secret, obj);
    expect(
      await verifyPaymobHmacSignature({
        obj: { ...obj, amount_cents: 100 },
        hmacHex: valid,
        secret,
      }),
    ).toBe(false);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: valid, secret: "wrong" })).toBe(false);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: undefined, secret })).toBe(false);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: "abcd", secret })).toBe(false);
    expect(await verifyPaymobHmacSignature({ obj, hmacHex: valid, secret: "" })).toBe(false);
  });
});
