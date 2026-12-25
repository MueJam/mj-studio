import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { classifySurface } from "../../src/lib/security";
import { proxy } from "../../src/proxy";
import { WEB_ROOT } from "./next-foundation-helpers";

describe("T-062 system pages, multi-root-layout safety, and HTTP 405 proxy guard", () => {
  it("keeps root app/ free of conflicting app/not-found.tsx and app/error.tsx without root app/layout.tsx", () => {
    expect(existsSync(resolve(WEB_ROOT, "src/app/layout.tsx"))).toBe(false);
    expect(existsSync(resolve(WEB_ROOT, "src/app/not-found.tsx"))).toBe(false);
    expect(existsSync(resolve(WEB_ROOT, "src/app/error.tsx"))).toBe(false);
    expect(existsSync(resolve(WEB_ROOT, "src/app/global-not-found.tsx"))).toBe(true);
    expect(existsSync(resolve(WEB_ROOT, "src/app/global-error.tsx"))).toBe(true);
    for (const groupBoundary of [
      "src/app/(site)/[locale]/not-found.tsx",
      "src/app/(site)/[locale]/(marketing)/error.tsx",
      "src/app/(auth)/[locale]/not-found.tsx",
      "src/app/(auth)/[locale]/(auth)/error.tsx",
      "src/app/(app)/[locale]/not-found.tsx",
      "src/app/(app)/[locale]/error.tsx",
      "src/app/(studio)/[locale]/not-found.tsx",
      "src/app/(studio)/[locale]/error.tsx",
    ]) {
      expect(existsSync(resolve(WEB_ROOT, groupBoundary)), groupBoundary).toBe(true);
    }
  });

  it("returns 405 with Allow: GET, HEAD and no-store for non-GET/HEAD document requests", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const) {
      for (const path of ["/en/sign-in", "/ar/sign-up", "/en/pricing", "/en/studio"]) {
        const req = new NextRequest(`https://muejam.test${path}`, { method });
        const res = proxy(req);
        expect(res.status, `${method} ${path}`).toBe(405);
        expect(res.headers.get("allow"), `${method} ${path}`).toBe("GET, HEAD");
        expect(res.headers.get("cache-control"), `${method} ${path}`).toBe("no-store");
        expect(res.headers.get("content-security-policy"), `${method} ${path}`).toContain(
          "default-src 'none'",
        );
      }
    }
  });

  it("allows GET and HEAD document requests and keeps /api/* excluded from proxy", () => {
    const getRes = proxy(new NextRequest("https://muejam.test/en/sign-in", { method: "GET" }));
    expect(getRes.status).not.toBe(405);
    expect(getRes.headers.get("cache-control")).toBe("private, no-store");
    const headRes = proxy(new NextRequest("https://muejam.test/ar/sign-in", { method: "HEAD" }));
    expect(headRes.status).not.toBe(405);
    expect(headRes.headers.get("cache-control")).toBe("private, no-store");

    for (const loginPath of ["/en/login", "/ar/login"]) {
      expect(classifySurface(loginPath), loginPath).toBe("auth");
      const loginRes = proxy(new NextRequest(`https://muejam.test${loginPath}`, { method: "GET" }));
      expect(loginRes.headers.get("cache-control"), loginPath).toBe("private, no-store");
    }

    const proxySource = readFileSync(resolve(WEB_ROOT, "src/proxy.ts"), "utf8");
    expect(proxySource).toContain("api(?:/|$)");
  });
});
