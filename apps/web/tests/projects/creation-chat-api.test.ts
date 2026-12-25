import { describe, expect, it } from "vitest";
import {
  appendBoundedEvents,
  cancelChatJob,
  controlChatJob,
  createChatJob,
  extractStoryboardScenes,
  MAX_CHAT_EVENTS,
  MAX_SSE_BUFFER_BYTES,
  retryChatJob,
  subscribeJobEvents,
} from "../../src/modules/creation/creation-chat-api";

describe("T-065 Creation Chat SSE streaming, UTF-8 splits, retention cap, and error envelopes", () => {
  it("decodes split multi-byte Arabic UTF-8 chunks cleanly and retains latest 100 events without dropping terminal completed event", async () => {
    const encoder = new TextEncoder();
    const parts: string[] = [];
    for (let i = 1; i <= 105; i++) {
      const eventType = i === 105 ? "completed" : "progress";
      const payload = JSON.stringify({
        id: `ev-${i}`,
        seq: i,
        eventType,
        payload: { message: i === 105 ? "تم تجهيز القصة المصورة" : `خطوة ${i}` },
        createdAtMs: i,
      });
      parts.push(`id: ev-${i}\nevent: ${eventType}\ndata: ${payload}\n\n`);
    }
    const allBytes = encoder.encode(parts.join(""));
    // Split every 7 bytes to force multi-byte Arabic UTF-8 boundaries across chunks.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let offset = 0; offset < allBytes.byteLength; offset += 7) {
          controller.enqueue(allBytes.slice(offset, offset + 7));
        }
        controller.close();
      },
    });
    const fetchImpl = (async () =>
      new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
      })) as typeof fetch;

    let retained: readonly import("../../src/modules/creation/creation-chat-api").CreationChatEvent[] =
      [];
    const ac = new AbortController();
    const res = await subscribeJobEvents(
      "job-1",
      (ev) => {
        retained = appendBoundedEvents(retained, ev, MAX_CHAT_EVENTS);
      },
      ac.signal,
      null,
      fetchImpl,
    );
    expect(res.kind).toBe("ok");
    expect(retained).toHaveLength(MAX_CHAT_EVENTS);
    const last = retained[retained.length - 1];
    expect(last?.eventType).toBe("completed");
    expect(last?.payload.message).toBe("تم تجهيز القصة المصورة");
  });

  it("aborts cleanly on malformed stream exceeding pending buffer cap and surfaces non-2xx SSE errors", async () => {
    const hugeNoNewline = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_SSE_BUFFER_BYTES + 128).fill(97));
        controller.close();
      },
    });
    const bufferRes = await subscribeJobEvents(
      "job-oom",
      () => undefined,
      new AbortController().signal,
      null,
      (async () => new Response(hugeNoNewline, { status: 200 })) as typeof fetch,
    );
    expect(bufferRes.kind).toBe("error");

    const unauthRes = await subscribeJobEvents(
      "job-unauth",
      () => undefined,
      new AbortController().signal,
      null,
      (async () => new Response(null, { status: 401 })) as typeof fetch,
    );
    expect(unauthRes.kind).toBe("unauthenticated");

    const unmountedRes = await subscribeJobEvents(
      "job-404",
      () => undefined,
      new AbortController().signal,
      null,
      (async () => new Response(null, { status: 404 })) as typeof fetch,
    );
    expect(unmountedRes.kind).toBe("unavailable");

    const aborted = new AbortController();
    const emittedOnAbort: unknown[] = [];
    const partialStream = new ReadableStream<Uint8Array>({
      start(controller) {
        const msg = JSON.stringify({
          id: "ev-abort",
          seq: 1,
          eventType: "progress",
          payload: { message: "late" },
          createdAtMs: 1,
        });
        controller.enqueue(new TextEncoder().encode(`data: ${msg}`));
        aborted.abort();
        controller.close();
      },
    });
    await subscribeJobEvents(
      "job-abort",
      (ev) => emittedOnAbort.push(ev),
      aborted.signal,
      null,
      (async () => new Response(partialStream, { status: 200 })) as typeof fetch,
    );
    expect(emittedOnAbort).toHaveLength(0);
  });

  it("maps 402 insufficient_credits, 409 conflict, 404/503 unavailable, and job controls", async () => {
    const creditFetch = (async () =>
      Response.json({ error: { code: "insufficient_credits" } }, { status: 402 })) as typeof fetch;
    expect((await createChatJob("p1", "Create reel", creditFetch)).kind).toBe(
      "insufficient_credits",
    );
    expect((await retryChatJob("j1", creditFetch)).kind).toBe("insufficient_credits");

    const conflictFetch = (async () =>
      Response.json({ error: { code: "job_slot_conflict" } }, { status: 409 })) as typeof fetch;
    expect((await createChatJob("p1", "Create reel", conflictFetch)).kind).toBe("conflict");

    const unmountedFetch = (async () => Response.json({}, { status: 503 })) as typeof fetch;
    expect((await controlChatJob("j1", "pause", undefined, unmountedFetch)).kind).toBe(
      "unavailable",
    );
    expect((await cancelChatJob("j1", unmountedFetch)).kind).toBe("unavailable");

    const scenes = extractStoryboardScenes({
      id: "j1",
      projectId: "p1",
      prompt: "demo",
      status: "completed",
      attempt: 1,
      reservedCredits: 10,
      configJson: {},
      resultJson: {
        storyboard: Array.from({ length: 40 }, (_, i) => ({
          sceneId: `s-${i}`,
          title: `Scene ${i}`,
          narration: "hi",
          durationSec: 3,
        })),
      },
      errorMessage: null,
      createdAtMs: 1,
      updatedAtMs: 2,
    });
    expect(scenes).toHaveLength(32);

    const draftScenes = extractStoryboardScenes({
      id: "j2",
      projectId: "p1",
      prompt: "draft",
      status: "running",
      attempt: 1,
      reservedCredits: 10,
      configJson: {
        storyboard: [{ sceneId: "d1", title: "Draft Scene", narration: "ok", durationSec: 2 }],
      },
      resultJson: null,
      errorMessage: null,
      createdAtMs: 1,
      updatedAtMs: 2,
    });
    expect(draftScenes[0]?.sceneId).toBe("d1");

    const ev = { id: "dup-1", seq: 1, eventType: "progress", payload: {}, createdAtMs: 1 };
    expect(appendBoundedEvents([ev], ev)).toHaveLength(1);
  });
});
