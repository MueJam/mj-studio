import { describe, expect, it } from "vitest";
import {
  fetchEdgeViewer,
  forwardableEdgeHeaders,
  getEdgeApiBaseUrl,
  isApiRoute,
  parseHttpOrigin,
  resolveDevApiOrigin,
  routeApiRequest,
  safeNextPath,
} from "../../src/lib/http";

describe("T-056 edge HTTP helpers", () => {
  it("validates origins and only rewrites dev /api when explicitly configured", () => {
    expect(parseHttpOrigin("http://127.0.0.1:8787/")).toBe("http://127.0.0.1:8787");
    expect(parseHttpOrigin("https://edge.example.com")).toBe("https://edge.example.com");
    expect(parseHttpOrigin("https://user:pass@edge.example.com")).toBeNull();
    expect(parseHttpOrigin("https://edge.example.com/path")).toBeNull();
    expect(parseHttpOrigin("javascript:alert(1)")).toBeNull();
    expect(parseHttpOrigin("")).toBeNull();
    expect(resolveDevApiOrigin(undefined)).toBeNull();
    expect(resolveDevApiOrigin("http://127.0.0.1:8787")).toBe("http://127.0.0.1:8787");
    expect(() => resolveDevApiOrigin("ftp://bad")).toThrow();
    expect(
      getEdgeApiBaseUrl({
        EDGE_API_ORIGIN: "http://127.0.0.1:8787",
        APP_ORIGIN: "https://muejam.com",
      }),
    ).toBe("http://127.0.0.1:8787");
    expect(getEdgeApiBaseUrl({ APP_ORIGIN: "https://muejam.com" })).toBe("https://muejam.com");
    expect(getEdgeApiBaseUrl({})).toBeNull();
  });

  it("forwards only allowlisted headers and validates safe next paths", () => {
    const picked = forwardableEdgeHeaders(
      new Headers({
        cookie: "session=abc",
        "accept-language": "ar",
        "user-agent": "vitest",
        authorization: "Bearer secret",
        "x-internal": "nope",
      }),
    );
    expect(picked.get("cookie")).toBe("session=abc");
    expect(picked.get("accept-language")).toBe("ar");
    expect(picked.get("user-agent")).toBe("vitest");
    expect(picked.has("authorization")).toBe(false);
    expect(picked.has("x-internal")).toBe(false);

    expect(safeNextPath("/ar/projects?x=1")).toBe("/ar/projects?x=1");
    expect(safeNextPath("//evil.example")).toBe("/en/projects");
    expect(safeNextPath("/\\evil")).toBe("/en/projects");
    expect(safeNextPath("https://evil.example")).toBe("/en/projects");
    expect(safeNextPath("/%2f%2fevil")).toBe("/en/projects");
    expect(safeNextPath(null)).toBe("/en/projects");
  });

  it("fetches the viewer through the edge with cookies and fails closed", async () => {
    const calls: Array<{ url: string; init: RequestInit; headers: Headers }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(url), init: init ?? {}, headers });
      return new Response(
        JSON.stringify({
          user: {
            id: "u1",
            email: "a@b.co",
            displayName: "Viewer",
            avatarUrl: null,
            mfaEnabled: false,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const viewer = await fetchEdgeViewer(new Headers({ cookie: "session=abc", "x-secret": "no" }), {
      env: { EDGE_API_ORIGIN: "http://edge.test" },
      fetchImpl,
    });
    expect(viewer?.displayName).toBe("Viewer");
    expect(calls[0]?.url).toBe("http://edge.test/api/auth/me");
    expect(calls[0]?.headers.get("cookie")).toBe("session=abc");
    expect(calls[0]?.headers.has("x-secret")).toBe(false);
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(calls[0]?.init.cache).toBe("no-store");

    let called = 0;
    const noCookieFetch = (async () => {
      called += 1;
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    expect(
      await fetchEdgeViewer(new Headers(), {
        env: { EDGE_API_ORIGIN: "http://edge.test" },
        fetchImpl: noCookieFetch,
      }),
    ).toBeNull();
    expect(called).toBe(0);
  });

  it("routes /api/* through the EDGE_API service binding and fails closed when unconfigured", async () => {
    expect(isApiRoute("/api")).toBe(true);
    expect(isApiRoute("/api/auth/me")).toBe(true);
    expect(isApiRoute("/apiary")).toBe(false);
    expect(isApiRoute("/en/api/auth")).toBe(false);

    const forwarded: Request[] = [];
    const binding = {
      async fetch(request: Request): Promise<Response> {
        forwarded.push(request);
        return new Response("proxied", { status: 201, headers: { "x-edge": "yes" } });
      },
    };
    const request = new Request("https://muejam.test/api/echo?probe=1", {
      method: "POST",
      headers: { cookie: "session=test", "content-type": "application/json" },
      body: JSON.stringify({ ok: true }),
    });
    const proxied = await routeApiRequest(request, { EDGE_API: binding });
    expect(proxied?.status).toBe(201);
    expect(proxied?.headers.get("x-edge")).toBe("yes");
    expect(forwarded).toHaveLength(1);
    expect(forwarded[0]?.url).toBe("https://muejam.test/api/echo?probe=1");
    expect(forwarded[0]?.method).toBe("POST");
    expect(forwarded[0]?.headers.get("cookie")).toBe("session=test");
    expect(await forwarded[0]?.text()).toBe(JSON.stringify({ ok: true }));

    expect(
      await routeApiRequest(new Request("https://muejam.test/en/projects"), { EDGE_API: binding }),
    ).toBeNull();

    const unconfigured = await routeApiRequest(new Request("https://muejam.test/api/echo"), {});
    expect(unconfigured?.status).toBe(503);
    expect(unconfigured).not.toBeNull();
    if (unconfigured !== null) {
      expect(((await unconfigured.json()) as { error: { code: string } }).error.code).toBe(
        "edge_api_unconfigured",
      );
    }

    const invalidOrigin = await routeApiRequest(new Request("https://muejam.test/api/echo"), {
      EDGE_API_ORIGIN: "ftp://bad",
    });
    expect(invalidOrigin?.status).toBe(502);

    const loop = await routeApiRequest(new Request("https://muejam.test/api/echo"), {
      EDGE_API_ORIGIN: "https://muejam.test",
    });
    expect(loop?.status).toBe(502);
    expect(loop).not.toBeNull();
    if (loop !== null) {
      expect(((await loop.json()) as { error: { code: string } }).error.code).toBe(
        "edge_api_origin_loop",
      );
    }
  });

  it("fetches viewer through the service binding when no explicit HTTP base is configured", async () => {
    const calls: Request[] = [];
    const binding = {
      async fetch(request: Request): Promise<Response> {
        calls.push(request);
        return new Response(
          JSON.stringify({
            user: {
              id: "u-binding",
              email: "binding@example.com",
              displayName: "Binding Viewer",
              avatarUrl: null,
              mfaEnabled: false,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      },
    };
    const viewer = await fetchEdgeViewer(
      new Headers({ cookie: "session=binding", authorization: "Bearer no" }),
      { env: { EDGE_API: binding, APP_ORIGIN: "https://muejam.test" } },
    );
    expect(viewer?.displayName).toBe("Binding Viewer");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://edge.internal/api/auth/me");
    expect(calls[0]?.headers.get("cookie")).toBe("session=binding");
    expect(calls[0]?.headers.has("authorization")).toBe(false);

    const invalidOrigin = await fetchEdgeViewer(new Headers({ cookie: "session=binding" }), {
      env: { EDGE_API: binding, EDGE_API_ORIGIN: "ftp://bad" },
    });
    expect(invalidOrigin).toBeNull();
    expect(calls).toHaveLength(1);
  });
});
