import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureWorkerBuild,
  nonceFromCsp,
  type RunningServer,
  startWorkerPreview,
} from "./next-foundation-helpers";

let worker: RunningServer;

describe("T-056 OpenNext Cloudflare worker runtime proof", () => {
  beforeAll(async () => {
    ensureWorkerBuild();
    worker = await startWorkerPreview();
  }, 180_000);

  afterAll(async () => {
    await worker?.close();
  });

  it("serves static hash CSP, dynamic nonce CSP and Studio isolation through workerd", async () => {
    const staticPage = await fetch(`${worker.origin}/en`);
    expect(staticPage.status).toBe(200);
    const staticCsp = staticPage.headers.get("content-security-policy") ?? "";
    expect(staticCsp).toContain("script-src 'self' 'sha256-");
    expect(staticCsp).not.toContain("nonce-");
    expect(staticCsp).not.toContain("unsafe-inline");
    expect(staticPage.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    const html = await staticPage.text();
    const scriptPath = /src="(\/_next\/static\/[^"]+\.js)"/.exec(html)?.[1] ?? "";
    expect(scriptPath).not.toBe("");
    const asset = await fetch(`${worker.origin}${scriptPath}`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(asset.headers.get("cross-origin-resource-policy")).toBe("same-origin");

    const studio = await fetch(`${worker.origin}/en/studio`);
    expect(studio.status).toBe(200);
    expect(studio.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(studio.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(studio.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(studio.headers.get("cache-control")).toBe("private, no-cache");
    const studioCsp = studio.headers.get("content-security-policy") ?? "";
    expect(nonceFromCsp(studioCsp)).not.toBe("");
    expect(studioCsp).toContain("'wasm-unsafe-eval'");
    expect(studioCsp).not.toContain("accept.paymob.com");

    const auth = await fetch(`${worker.origin}/en/sign-in`);
    expect(auth.status).toBe(200);
    const authCsp = auth.headers.get("content-security-policy") ?? "";
    expect(nonceFromCsp(authCsp)).not.toBe("");
    expect(authCsp).not.toContain("wasm-unsafe-eval");
    expect(auth.headers.get("cross-origin-embedder-policy")).toBeNull();

    const root = await fetch(`${worker.origin}/`, {
      redirect: "manual",
      headers: { "accept-language": "ar-EG,ar;q=0.9" },
    });
    expect(root.status).toBe(307);
    expect(new URL(root.headers.get("location") ?? "/", worker.origin).pathname).toBe("/ar");
  });
});
