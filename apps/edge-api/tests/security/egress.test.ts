import { describe, expect, it, vi } from "vitest";
import { createEgressClient } from "../../src/egress/client";
import {
  createHostAllowlist,
  EgressError,
  STOCK_EGRESS_HOSTS,
  validateEgressUrl,
} from "../../src/egress/url-policy";

function streamResponse(
  chunks: readonly string[],
  init: ResponseInit & { readonly stall?: boolean },
  onCancel?: () => void,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      if (!init.stall) controller.close();
    },
    cancel() {
      onCancel?.();
    },
  });
  return new Response(stream, { status: init.status ?? 200, headers: init.headers });
}

describe("egress URL policy and allowlist", () => {
  it("normalizes exact allowlisted hosts without wildcard or suffix matching", () => {
    const allowlist = createHostAllowlist(["CDN.Example.COM.", "api.example.com"]);
    expect(allowlist.has("cdn.example.com")).toBe(true);
    expect(allowlist.has("api.example.com")).toBe(true);
    expect(allowlist.has("evil-api.example.com")).toBe(false);
    expect(allowlist.has("sub.api.example.com")).toBe(false);
    expect(() => createHostAllowlist(["*.example.com"])).toThrow();
    expect(() => createHostAllowlist(["https://example.com"])).toThrow();
    expect(() => createHostAllowlist([""])).toThrow();
    expect(STOCK_EGRESS_HOSTS.has("api.pexels.com")).toBe(true);
    expect(validateEgressUrl("https://cdn.example.com./path?x=1", allowlist).hostname).toBe(
      "cdn.example.com.",
    );
    expect(() => validateEgressUrl("https://evil.example.com/path", allowlist)).toThrow(
      EgressError,
    );
  });

  it("rejects non-HTTPS, credentials, non-default ports, literal IPs and local hosts", () => {
    const allowlist = createHostAllowlist(["cdn.example.com"]);
    const rejected = [
      "http://cdn.example.com/file",
      "ws://cdn.example.com/file",
      "file:///etc/passwd",
      "https://user:pass@cdn.example.com/file",
      "https://cdn.example.com:8443/file",
      "https://127.0.0.1/file",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/file",
      "https://[::ffff:127.0.0.1]/file",
      "https://2130706433/file",
      "https://0x7f000001/file",
      "https://localhost/file",
      "https://sub.localhost/file",
      "https://service.local/file",
      "https://db.internal/file",
      "https://cdn.example.com.evil.test/file",
      "//evil.example/file",
      "not-a-url",
    ];
    for (const candidate of rejected) {
      expect(() => validateEgressUrl(candidate, allowlist), candidate).toThrow(EgressError);
    }
    expect(() => validateEgressUrl("https://cdn.example.com/file", allowlist)).not.toThrow();
  });
});

describe("allowlisted egress client", () => {
  const allowedHosts = createHostAllowlist(["cdn.example.com", "provider.example"]);
  const allowedMimeTypes = new Set(["image/jpeg", "application/json"]);

  it("blocks disallowed hosts before calling fetch", async () => {
    const fetchFn = vi.fn();
    const client = createEgressClient({ allowedHosts, fetchFn });
    await expect(
      client.fetch("https://evil.example/steal", {}, { allowedMimeTypes }),
    ).rejects.toMatchObject({ code: "host_not_allowed" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("forces redirect manual, rejects 3xx, and cancels rejected bodies", async () => {
    let canceledRedirect = false;
    const fetchFn = vi.fn(async (_input: string, _init?: RequestInit) => {
      return streamResponse(["redirect-body"], { status: 302 }, () => {
        canceledRedirect = true;
      });
    });
    const client = createEgressClient({ allowedHosts, fetchFn });
    await expect(
      client.fetch("https://cdn.example.com/file", { redirect: "follow" } as never, {
        allowedMimeTypes,
      }),
    ).rejects.toMatchObject({ code: "redirect_blocked" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const passedInit = (fetchFn.mock.calls[0]?.[1] ?? {}) as RequestInit;
    expect(passedInit.redirect).toBe("manual");
    expect(passedInit.credentials).toBe("omit");
    expect(canceledRedirect).toBe(true);

    let canceledError = false;
    const errorClient = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        streamResponse(["upstream-error"], { status: 503 }, () => {
          canceledError = true;
        }),
    });
    await expect(
      errorClient.fetch("https://cdn.example.com/file", {}, { allowedMimeTypes }),
    ).rejects.toMatchObject({ code: "upstream_status" });
    expect(canceledError).toBe(true);
  });

  it("enforces normalized MIME allowlist and cancels rejected streams", async () => {
    let canceled = false;
    const client = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        streamResponse(
          ["<svg/>"],
          {
            status: 200,
            headers: { "content-type": "image/svg+xml; charset=utf-8" },
          },
          () => {
            canceled = true;
          },
        ),
    });
    await expect(
      client.fetch("https://cdn.example.com/logo", {}, { allowedMimeTypes }),
    ).rejects.toMatchObject({ code: "mime_not_allowed" });
    expect(canceled).toBe(true);
  });

  it("reads allowlisted content and normalizes MIME parameters", async () => {
    const client = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        new Response("hello", {
          status: 200,
          headers: { "content-type": "Application/JSON; charset=utf-8" },
        }),
    });
    const result = await client.fetch(
      "https://cdn.example.com/data",
      { headers: { Cookie: "secret=1", Accept: "application/json" } },
      { allowedMimeTypes, maxResponseBytes: 5 },
    );
    expect(result.status).toBe(200);
    expect(result.contentType).toBe("application/json");
    expect(new TextDecoder().decode(result.bytes)).toBe("hello");
  });

  it("rejects oversize Content-Length and chunked overflow while canceling readers", async () => {
    let canceledByHeader = false;
    const headerClient = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        streamResponse(
          ["ignored"],
          { status: 200, headers: { "content-type": "application/json", "content-length": "11" } },
          () => {
            canceledByHeader = true;
          },
        ),
    });
    await expect(
      headerClient.fetch(
        "https://cdn.example.com/big",
        {},
        { allowedMimeTypes, maxResponseBytes: 10 },
      ),
    ).rejects.toMatchObject({ code: "response_too_large" });
    expect(canceledByHeader).toBe(true);

    let canceledStream = false;
    const chunkedClient = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        streamResponse(
          ["12345", "67890"],
          { status: 200, headers: { "content-type": "application/json" }, stall: true },
          () => {
            canceledStream = true;
          },
        ),
    });
    await expect(
      chunkedClient.fetch(
        "https://cdn.example.com/chunked",
        {},
        { allowedMimeTypes, maxResponseBytes: 9 },
      ),
    ).rejects.toMatchObject({ code: "response_too_large" });
    expect(canceledStream).toBe(true);
  });

  it("aborts stalled body reads after headers via full-lifecycle timeout and cancels the stream", async () => {
    let canceled = false;
    const client = createEgressClient({
      allowedHosts,
      fetchFn: async () =>
        streamResponse(
          ["partial"],
          { status: 200, headers: { "content-type": "application/json" }, stall: true },
          () => {
            canceled = true;
          },
        ),
    });
    const startedMs = Date.now();
    await expect(
      client.fetch(
        "https://cdn.example.com/stalled",
        {},
        { allowedMimeTypes, maxResponseBytes: 100, timeoutMs: 30 },
      ),
    ).rejects.toMatchObject({ code: "timeout" });
    expect(Date.now() - startedMs).toBeLessThan(1_000);
    expect(canceled).toBe(true);
  });
});
