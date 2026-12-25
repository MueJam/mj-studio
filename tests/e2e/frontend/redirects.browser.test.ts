import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type RunningServer,
  startNextProduction,
} from "../../../apps/web/tests/routes/next-foundation-helpers";

let server: RunningServer;

async function getManual(path: string, headers: Record<string, string> = {}) {
  return fetch(`${server.origin}${path}`, { redirect: "manual", headers });
}

function locationPath(res: Response): string {
  const raw = res.headers.get("location") ?? "";
  const url = new URL(raw, server.origin);
  return `${url.pathname}${url.search}`;
}

const REDIRECT_CASES: ReadonlyArray<readonly [string, string]> = [
  ["/login", "/en/sign-in"],
  ["/login/", "/en/sign-in"],
  ["/ar/login", "/ar/sign-in"],
  ["/AR/login/", "/ar/sign-in"],
  ["/register", "/en/sign-up"],
  ["/auth", "/en/sign-in"],
  ["/en/auth", "/en/sign-in"],
  ["/auth/reset-password?token=abc", "/en/auth/reset-password?token=abc"],
  ["/payment-success", "/en/billing/success"],
  ["/payment/success", "/en/billing/success"],
  ["/settings", "/en/settings/profile"],
  ["/en/settings", "/en/settings/profile"],
  ["/settings/security", "/en/settings/security"],
  ["/projects?tab=templates", "/en/templates"],
  ["/ar/projects?new=true", "/ar/projects/new"],
  ["/studio?project=local-abc-1&gclid=z", "/en/studio/local-abc-1"],
  ["/studio?brandKitId=kit_1&ref=mail", "/en/studio?brandKitId=kit_1"],
  [
    "/checkout?product=creator_monthly&utm_source=x&fbclid=y",
    "/en/checkout?product=creator_monthly",
  ],
  ["/creators/transcript", "/en/speak"],
  ["/creators/workflow", "/en/edit"],
  ["/creators/tts", "/en/speak"],
  ["/creators/clone", "/en/speak"],
  ["/creators/ai-chat", "/en/edit"],
  ["/products/text-to-speech", "/en/speak"],
  ["/products/voice-cloning", "/en/speak"],
  ["/solutions/content-creators", "/en"],
  ["/solutions/marketers", "/en/for-agencies"],
  ["/compare", "/en/pricing"],
  ["/for-agencies", "/en/for-agencies"],
  ["/recipes", "/en/recipes"],
];

const GONE_CASES: readonly string[] = [
  "/remotion-poc",
  "/remotion-poc/",
  "/Remotion-Poc",
  "/en/remotion-poc",
  "/ar/remotion-poc/",
  "/early-access",
  "/waitlist",
  "/design-system",
  "/404",
  "/405",
  "/app",
  "/studio.html",
  "/Studio.html",
  "/app.html",
  "/index.html",
  "/pricing.html",
  "/en/studio.html",
];

describe("T-072 live 307/308/410/404 redirect & retirement surface", () => {
  beforeAll(async () => {
    server = await startNextProduction();
  }, 180_000);

  afterAll(async () => {
    await server?.close();
  });

  it("handles root 307 locale detection with Vary & no-store", async () => {
    const arCookie = await getManual("/", { cookie: "muejam_locale=ar" });
    expect(arCookie.status).toBe(307);
    expect(locationPath(arCookie)).toBe("/ar");
    expect(arCookie.headers.get("cache-control")).toBe("private, no-store");
    expect(arCookie.headers.get("vary") ?? "").toMatch(/Accept-Language/i);

    const enLang = await getManual("/?utm_source=test", { "accept-language": "en-US,en;q=0.9" });
    expect(enLang.status).toBe(307);
    expect(locationPath(enLang)).toBe("/en");
  });

  it("serves every approved 308 redirect in a single hop", async () => {
    for (const [source, expected] of REDIRECT_CASES) {
      const res = await getManual(source);
      expect(res.status, source).toBe(308);
      expect(locationPath(res), source).toBe(expected);
    }
  });

  it("serves 410 Gone with cache headers for retired paths and 404 for unknown paths", async () => {
    for (const path of GONE_CASES) {
      const res = await getManual(path);
      expect(res.status, path).toBe(410);
      expect(res.headers.get("cache-control"), path).toBe("public, max-age=3600");
    }
    const missingEn = await getManual("/en/does-not-exist-t072");
    expect(missingEn.status).toBe(404);
    const missingAr = await getManual("/ar/does-not-exist-t072");
    expect(missingAr.status).toBe(404);
  });
});
