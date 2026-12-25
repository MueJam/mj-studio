import { describe, expect, it } from "vitest";
import { handleIngestRequest } from "../../src/lib/analytics/ingest-handler";
import {
  containsBlockedReplayEvent,
  INGEST_MAX_BODY_BYTES,
  isSameOriginIngestRequest,
  normalizeContentType,
  resolvePostHogOrigin,
  sanitizeIngestHeaders,
  validateIngestPath,
} from "../../src/lib/analytics/proxy-policy";

describe("T-063 hardened first-party /ingest/* proxy", () => {
  it("validates PostHog origins and allowlists only safe capture paths", () => {
    expect(resolvePostHogOrigin({})).toBe("https://eu.i.posthog.com");
    expect(resolvePostHogOrigin({ POSTHOG_HOST: "https://us.i.posthog.com" })).toBe(
      "https://us.i.posthog.com",
    );
    expect(resolvePostHogOrigin({ POSTHOG_HOST: "https://evil.example" })).toBeNull();
    expect(resolvePostHogOrigin({ POSTHOG_HOST: "http://127.0.0.1:9999" })).toBeNull();
    expect(
      resolvePostHogOrigin({
        POSTHOG_HOST: "http://127.0.0.1:9999",
        ALLOW_INSECURE_POSTHOG_HOST: "1",
      }),
    ).toBe("http://127.0.0.1:9999");

    expect(validateIngestPath(["capture"])).toBe("capture/");
    expect(validateIngestPath(["e"])).toBe("e/");
    expect(validateIngestPath(["batch"])).toBe("batch/");
    expect(validateIngestPath(["i", "v0", "e"])).toBe("i/v0/e/");
    for (const blocked of [["s"], ["decide"], [".."], ["capture", "%2f.."], ["flags"], []]) {
      expect(validateIngestPath(blocked), JSON.stringify(blocked)).toBeNull();
    }
  });

  it("enforces same-origin, Content-Type normalization, header stripping, and replay event blocking", () => {
    expect(
      isSameOriginIngestRequest(
        new Request("https://muejam.com/ingest/capture/", {
          method: "POST",
          headers: { origin: "https://muejam.com" },
        }),
      ),
    ).toBe(true);
    expect(
      isSameOriginIngestRequest(
        new Request("https://muejam.com/ingest/capture/", {
          method: "POST",
          headers: { origin: "https://evil.example" },
        }),
      ),
    ).toBe(false);
    expect(
      isSameOriginIngestRequest(
        new Request("https://muejam.com/ingest/capture/", {
          method: "POST",
          headers: { "sec-fetch-site": "same-origin" },
        }),
      ),
    ).toBe(true);

    expect(normalizeContentType("text/plain;charset=UTF-8")).toBe("text/plain");
    expect(normalizeContentType("application/json; charset=utf-8")).toBe("application/json");
    const stripped = sanitizeIngestHeaders(
      new Headers({
        "content-type": "text/plain;charset=UTF-8",
        accept: "application/json",
        cookie: "secret=1",
        authorization: "Bearer nope",
        referer: "https://muejam.com/reset?token=abc",
        "x-forwarded-for": "1.2.3.4",
      }),
    );
    expect(stripped.get("content-type")).toBe("application/json");
    expect(stripped.has("cookie")).toBe(false);
    expect(stripped.has("authorization")).toBe(false);
    expect(stripped.has("referer")).toBe(false);
    expect(stripped.has("x-forwarded-for")).toBe(false);

    expect(containsBlockedReplayEvent({ event: "$snapshot" })).toBe(true);
    expect(
      containsBlockedReplayEvent({ batch: [{ event: "cta_clicked" }, { event: "$rageclick" }] }),
    ).toBe(true);
    expect(containsBlockedReplayEvent([{ event: "$autocapture" }])).toBe(true);
    expect(containsBlockedReplayEvent({ batch: [{ event: "cta_clicked" }] })).toBe(false);
  });

  it("blocks cross-origin (403), disallowed path (404), non-JSON (415), streaming overflow (413), and replay smuggling (400)", async () => {
    const cross = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://evil.example", "content-type": "application/json" },
        body: JSON.stringify({ event: "cta_clicked" }),
      }),
      ["capture"],
      { env: { POSTHOG_KEY: "phc_server" } },
    );
    expect(cross.status).toBe(403);

    const replayPath = await handleIngestRequest(
      new Request("https://muejam.test/ingest/s/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: "{}",
      }),
      ["s"],
      { env: { POSTHOG_KEY: "phc_server" } },
    );
    expect(replayPath.status).toBe(404);

    const badType = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "text/html" },
        body: "<script/>",
      }),
      ["capture"],
      { env: { POSTHOG_KEY: "phc_server" } },
    );
    expect(badType.status).toBe(415);

    // Streaming body over 64 KiB without Content-Length header
    const bigStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(INGEST_MAX_BODY_BYTES + 10));
        controller.close();
      },
    });
    const bigRes = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: bigStream,
        // @ts-expect-error duplex required by Node Request with ReadableStream
        duplex: "half",
      }),
      ["capture"],
      { env: { POSTHOG_KEY: "phc_server" } },
    );
    expect(bigRes.status).toBe(413);

    const smuggled = await handleIngestRequest(
      new Request("https://muejam.test/ingest/batch/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: JSON.stringify({ batch: [{ event: "cta_clicked" }, { event: "$heatmaps_data" }] }),
      }),
      ["batch"],
      { env: { POSTHOG_KEY: "phc_server" } },
    );
    expect(smuggled.status).toBe(400);
  });

  it("injects server POSTHOG_KEY, returns 204 when unconfigured, rejects 3xx redirects, and never leaks upstream errors", async () => {
    const unconfigured = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: JSON.stringify({ event: "cta_clicked", distinct_id: "d1", properties: {} }),
      }),
      ["capture"],
      { env: {} },
    );
    expect(unconfigured.status).toBe(204);

    let forwardedBody: Record<string, unknown> = {};
    let forwardedRedirect: RequestRedirect | undefined;
    const okRes = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "text/plain;charset=UTF-8" },
        body: JSON.stringify({
          api_key: "attacker-relay-key",
          event: "cta_clicked",
          distinct_id: "d1",
          properties: { locale: "en" },
        }),
      }),
      ["capture"],
      {
        env: { POSTHOG_KEY: "phc_real_key" },
        fetchImpl: (async (_url, init) => {
          forwardedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
          forwardedRedirect = init?.redirect;
          return new Response("ok", { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(okRes.status).toBe(204);
    expect(forwardedBody.api_key).toBe("phc_real_key");
    expect(forwardedRedirect).toBe("manual");

    const primitive = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: "42",
      }),
      ["capture"],
      { env: { POSTHOG_KEY: "phc_real_key" } },
    );
    expect(primitive.status).toBe(400);

    let forwardedBatch: Record<string, unknown> = {};
    const batchRes = await handleIngestRequest(
      new Request("https://muejam.test/ingest/batch/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: JSON.stringify({
          batch: [
            {
              event: "cta_clicked",
              api_key: "smuggled",
              token: "smuggled-tok",
              properties: { locale: "en", token: "nested-tok" },
            },
          ],
        }),
      }),
      ["batch"],
      {
        env: { POSTHOG_KEY: "phc_real_key" },
        fetchImpl: (async (_url, init) => {
          forwardedBatch = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return new Response("ok", { status: 200 });
        }) as typeof fetch,
      },
    );
    expect(batchRes.status).toBe(204);
    expect(forwardedBatch.api_key).toBe("phc_real_key");
    const firstItem = (forwardedBatch.batch as Array<Record<string, unknown>>)[0];
    expect("api_key" in (firstItem ?? {})).toBe(false);
    expect("token" in (firstItem ?? {})).toBe(false);
    expect("token" in ((firstItem?.properties as Record<string, unknown>) ?? {})).toBe(false);

    const redirectRes = await handleIngestRequest(
      new Request("https://muejam.test/ingest/capture/", {
        method: "POST",
        headers: { origin: "https://muejam.test", "content-type": "application/json" },
        body: JSON.stringify({ event: "cta_clicked", distinct_id: "d1" }),
      }),
      ["capture"],
      {
        env: { POSTHOG_KEY: "phc_real_key" },
        fetchImpl: (async () =>
          new Response("sensitive upstream error", {
            status: 302,
            headers: { location: "https://evil.example" },
          })) as typeof fetch,
      },
    );
    expect(redirectRes.status).toBe(502);
    expect(await redirectRes.text()).not.toContain("sensitive upstream error");
  });
});
