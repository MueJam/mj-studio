import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ensureWorkerBuild,
  type RunningServer,
  type StubEdgeServer,
  startNextDev,
  startStubEdgeServer,
  stubState,
} from "./next-foundation-helpers";

let server: RunningServer;
let stub: StubEdgeServer;

describe("T-056 Next dev rewrite and locale proxy", () => {
  beforeAll(async () => {
    await ensureWorkerBuild();
    stub = await startStubEdgeServer();
    server = await startNextDev({ EDGE_API_ORIGIN: stub.origin });
  }, 420_000);

  afterAll(async () => {
    await server?.close();
    await stub?.close();
  });

  it("rewrites /api/* to EDGE_API_ORIGIN and preserves cookies", async () => {
    const response = await fetch(`${server.origin}/api/echo?probe=1`, {
      headers: { cookie: "session=test; theme=dark", "accept-language": "ar-EG" },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; path: string; cookie: string | null };
    expect(body.ok).toBe(true);
    expect(body.path).toContain("/api/echo?probe=1");
    expect(body.cookie).toContain("session=test");
    const hit = stubState.requests.find((req) => req.url.startsWith("/api/echo"));
    expect(hit).toBeDefined();
    expect(hit?.headers.cookie).toContain("session=test");
    expect(hit?.headers["accept-language"]).toBe("ar-EG");
  });

  it("runs the locale proxy in development with nonce CSP", async () => {
    const root = await fetch(`${server.origin}/`, {
      redirect: "manual",
      headers: { "accept-language": "ar-EG,ar;q=0.9" },
    });
    expect(root.status).toBe(307);
    expect(new URL(root.headers.get("location") ?? "/", server.origin).pathname).toBe("/ar");

    const page = await fetch(`${server.origin}/en/studio`);
    expect(page.status).toBe(200);
    expect(page.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(page.headers.get("cross-origin-embedder-policy")).toBe("require-corp");
    expect(page.headers.get("content-security-policy")).toContain("'nonce-");
    expect(await page.text()).toContain('data-surface="studio"');
  });
});
