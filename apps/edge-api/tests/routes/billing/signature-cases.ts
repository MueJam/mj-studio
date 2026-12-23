import { describe, expect, it } from "vitest";
import { verifyStripeWebhookSignature } from "../../../src/routes/billing";

const SECRET = "whsec_test_billing_secret";
const NOW_SEC = 1_700_000_000;
const BODY = '{"id":"evt_1", "type":"checkout.session.completed"}';

async function hmacHex(secret: string, timestampSec: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = new TextEncoder().encode(`${timestampSec}.${body}`);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
  return Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("Stripe webhook signature verification", () => {
  it("accepts a valid raw-body HMAC-SHA256 signature with multiple v1 candidates", async () => {
    const rawBody = new TextEncoder().encode(BODY);
    const valid = await hmacHex(SECRET, NOW_SEC, BODY);
    const header = `t=${NOW_SEC}, v1=${"0".repeat(64)}, v1=${valid}`;
    await expect(
      verifyStripeWebhookSignature({
        rawBody,
        header,
        secret: SECRET,
        nowSec: NOW_SEC,
        toleranceSec: 300,
      }),
    ).resolves.toBe(true);
  });

  it("rejects tampered raw bodies, wrong secrets, and missing or malformed headers", async () => {
    const rawBody = new TextEncoder().encode(BODY);
    const valid = await hmacHex(SECRET, NOW_SEC, BODY);
    const header = `t=${NOW_SEC},v1=${valid}`;
    const cases = [
      { rawBody: new TextEncoder().encode(`${BODY} `), header, secret: SECRET },
      { rawBody, header, secret: "whsec_wrong" },
      { rawBody, header: undefined, secret: SECRET },
      { rawBody, header: "", secret: SECRET },
      { rawBody, header: `t=${NOW_SEC},v1=nothex`, secret: SECRET },
      { rawBody, header: `t=${NOW_SEC},v1=${valid.slice(0, 62)}`, secret: SECRET },
      { rawBody, header: `v1=${valid}`, secret: SECRET },
      { rawBody, header: `t=${NOW_SEC}`, secret: SECRET },
      { rawBody, header: `t=abc,v1=${valid}`, secret: SECRET },
      {
        rawBody,
        header: `t=${NOW_SEC},t=${NOW_SEC},v1=${valid}`,
        secret: SECRET,
      },
      { rawBody, header: `t=${NOW_SEC},v1=${valid}${"0".repeat(64)}`, secret: SECRET },
    ];
    for (const candidate of cases) {
      await expect(
        verifyStripeWebhookSignature({
          ...candidate,
          nowSec: NOW_SEC,
          toleranceSec: 300,
        }),
        JSON.stringify({ header: candidate.header, secret: candidate.secret }),
      ).resolves.toBe(false);
    }
  });

  it("enforces timestamp tolerance boundaries on both stale and future signatures", async () => {
    const rawBody = new TextEncoder().encode(BODY);
    const makeHeader = async (ts: number) => `t=${ts},v1=${await hmacHex(SECRET, ts, BODY)}`;
    const oldHeader = await makeHeader(NOW_SEC - 300);
    const staleHeader = await makeHeader(NOW_SEC - 301);
    const futureHeader = await makeHeader(NOW_SEC + 300);
    const tooFutureHeader = await makeHeader(NOW_SEC + 301);

    for (const [header, expected] of [
      [oldHeader, true],
      [staleHeader, false],
      [futureHeader, true],
      [tooFutureHeader, false],
    ] as const) {
      await expect(
        verifyStripeWebhookSignature({
          rawBody,
          header,
          secret: SECRET,
          nowSec: NOW_SEC,
          toleranceSec: 300,
        }),
      ).resolves.toBe(expected);
    }
  });
});
