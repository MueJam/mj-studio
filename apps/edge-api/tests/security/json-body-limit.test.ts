import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import { getValidatedJsonBody, MAX_JSON_BODY_BYTES } from "../../src/middleware/json-body-limit";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import {
  createAccessCookieHeader,
  createTestClock,
  createTestEnv,
  TEST_APP_ORIGIN,
} from "./helpers";

function encodeChunkedStream(text: string, chunkSize = 16_384): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        controller.enqueue(bytes.slice(offset, offset + chunkSize));
      }
      controller.close();
    },
  });
}

async function buildJsonTestApp() {
  const clock = createTestClock();
  const config = loadEdgeSecurityConfig(createTestEnv());
  const cookie = await createAccessCookieHeader(config, { nowMs: clock.now() });
  const app = createEdgeSecurityApp({ config, nowFn: clock.now });
  app.post("/api/echo", async (c) => {
    const payload = (await c.req.json()) as { x: string };
    return c.json({ ok: true, length: payload.x.length });
  });
  app.post("/api/echo-helper", (c) => {
    const payload = getValidatedJsonBody<{ x: string }>(c);
    return c.json({ ok: true, length: payload.x.length });
  });
  app.post("/api/raw", async (c) => {
    const text = await c.req.text();
    return c.json({ ok: true, length: text.length });
  });
  const request = (path: string, init: RequestInit & { duplex?: "half" } = {}) => {
    const method = (init.method ?? "GET").toUpperCase();
    const csrfHeader = method === "GET" || method === "HEAD" ? {} : { origin: TEST_APP_ORIGIN };
    return app.fetch(
      new Request(`${TEST_APP_ORIGIN}${path}`, {
        ...init,
        headers: { cookie, ...csrfHeader, ...(init.headers ?? {}) },
      } as RequestInit),
    );
  };
  return { app, cookie, request };
}

describe("256 KiB JSON body cap", () => {
  it("accepts exactly 262144 bytes and lets downstream c.req.json() parse a normal request", async () => {
    const { request } = await buildJsonTestApp();
    const prefix = '{"x":"';
    const suffix = '"}';
    const body = `${prefix}${"a".repeat(MAX_JSON_BODY_BYTES - prefix.length - suffix.length)}${suffix}`;
    expect(new TextEncoder().encode(body).byteLength).toBe(MAX_JSON_BODY_BYTES);

    const response = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": String(body.length) },
      body,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      length: body.length - prefix.length - suffix.length,
    });
  });

  it("rejects 262145 bytes with JSON 413 and no-store", async () => {
    const { request } = await buildJsonTestApp();
    const body = `${"a".repeat(MAX_JSON_BODY_BYTES + 1)}`;
    const response = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: `{"x":"${"a".repeat(MAX_JSON_BODY_BYTES - 7)}"}`,
    });
    expect(response.status).toBe(413);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: { code: "payload_too_large" } });
    void body;
  });

  it("reconstructs accepted chunked requests with no Content-Length for c.req.json()", async () => {
    const { request } = await buildJsonTestApp();
    const payload = { x: "chunked-value" };
    const serialized = JSON.stringify(payload);
    const stream = encodeChunkedStream(serialized, 3);
    const response = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, length: payload.x.length });

    const helperResponse = await request("/api/echo-helper", {
      method: "POST",
      headers: { "content-type": "application/problem+json; charset=utf-8" },
      body: encodeChunkedStream(serialized, 2),
      duplex: "half",
    });
    expect(helperResponse.status).toBe(200);
    expect(await helperResponse.json()).toEqual({ ok: true, length: payload.x.length });
  });

  it("rejects chunked overflow and cancels the reader when Content-Length lies or is absent", async () => {
    const { request } = await buildJsonTestApp();
    const stream = encodeChunkedStream("a".repeat(MAX_JSON_BODY_BYTES + 64));
    const response = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: stream,
      duplex: "half",
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "payload_too_large" } });

    let canceled = false;
    const oversized = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("{}"));
      },
      cancel() {
        canceled = true;
      },
    });
    const headerResponse = await request("/api/echo", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(MAX_JSON_BODY_BYTES + 1),
      },
      body: oversized,
      duplex: "half",
    });
    expect(headerResponse.status).toBe(413);
    expect(canceled).toBe(true);
  });

  it("enforces the byte cap on non-JSON content types and rejects malformed Content-Length", async () => {
    const { request } = await buildJsonTestApp();
    const smallRawBody = "z".repeat(64);
    const small = await request("/api/raw", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: smallRawBody,
    });
    expect(small.status).toBe(200);
    expect(await small.json()).toEqual({ ok: true, length: smallRawBody.length });

    const rawBody = "z".repeat(MAX_JSON_BODY_BYTES + 10);
    const response = await request("/api/raw", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: rawBody,
    });
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ error: { code: "payload_too_large" } });

    const oversizedJsonAsText = JSON.stringify({ x: "a".repeat(MAX_JSON_BODY_BYTES) });
    const echoBypass = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: oversizedJsonAsText,
    });
    expect(echoBypass.status).toBe(413);

    const malformed = await request("/api/echo", {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": "abc" },
      body: "{}",
    });
    expect(malformed.status).toBe(400);
  });
});

describe("GET or GET-like JSON bodies", () => {
  it("does not crash when GET has no body", async () => {
    const config = loadEdgeSecurityConfig(createTestEnv());
    const clock = createTestClock();
    const cookie = await createAccessCookieHeader(config, { nowMs: clock.now() });
    const app = createEdgeSecurityApp({ config, nowFn: clock.now });
    app.get("/api/ping", (c) => c.json({ ok: true }));
    const response = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/ping`, { headers: { cookie } }),
    );
    expect(response.status).toBe(200);
  });
});
