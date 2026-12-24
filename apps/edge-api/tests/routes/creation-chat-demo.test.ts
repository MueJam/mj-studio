import { describe, expect, it } from "vitest";
import {
  apiReq,
  createChatDemoHarness,
  OWNER_A,
  OWNER_B,
  PROJECT_A,
  PROJECT_B,
} from "./creation-chat-demo-harness";

describe("T-050 Creation Chat routes", () => {
  it("enforces default-deny 401 when unauthenticated", async () => {
    const h = createChatDemoHarness();
    const res = await h.app.request(apiReq("GET", "/api/creation-chat/jobs"));
    expect(res.status).toBe(401);
  });

  it("claims running slot BEFORE reserveCredits and supports idempotent replay", async () => {
    const h = createChatDemoHarness({ initialCredits: 50, defaultJobCredits: 10 });
    const cookieA = await h.cookieFor(OWNER_A);
    const body = {
      projectId: PROJECT_A,
      idempotencyKey: "idem-key-1",
      prompt: "Make a 15s Nile sunset reel",
    };

    const res1 = await h.app.request(
      apiReq("POST", "/api/creation-chat/jobs", { body, cookie: cookieA }),
    );
    expect(res1.status).toBe(201);
    const data1 = (await res1.json()) as {
      job: { id: string; reservationKey: string };
      replayed: boolean;
    };
    expect(data1.replayed).toBe(false);
    expect(data1.job.reservationKey).toBe(`chat-job:${data1.job.id}:attempt:1`);
    expect(h.timeline.slice(0, 2)).toEqual(["claimRunningSlot", "reserveCredits"]);
    expect(h.ledger.getAvailable()).toBe(40);
    expect(h.ledger.getReserved()).toBe(10);

    const res2 = await h.app.request(
      apiReq("POST", "/api/creation-chat/jobs", { body, cookie: cookieA }),
    );
    expect(res2.status).toBe(200);
    const data2 = (await res2.json()) as { job: { id: string }; replayed: boolean };
    expect(data2.replayed).toBe(true);
    expect(data2.job.id).toBe(data1.job.id);
    expect(h.ledger.getReserved()).toBe(10);

    const conflict = await h.app.request(
      apiReq("POST", "/api/creation-chat/jobs", {
        body: { ...body, prompt: "Different prompt" },
        cookie: cookieA,
      }),
    );
    expect(conflict.status).toBe(409);
  });

  it("isolates jobs across tenants and releases exact persisted reservationKey on cancel/delete", async () => {
    const h = createChatDemoHarness({ initialCredits: 50, defaultJobCredits: 10 });
    const cookieA = await h.cookieFor(OWNER_A);
    const cookieB = await h.cookieFor(OWNER_B);

    const createRes = await h.app.request(
      apiReq("POST", "/api/creation-chat/jobs", {
        body: { projectId: PROJECT_A, idempotencyKey: "k-cancel", prompt: "Test cancel" },
        cookie: cookieA,
      }),
    );
    const created = (await createRes.json()) as { job: { id: string; reservationKey: string } };
    const jobId = created.job.id;

    expect(
      (await h.app.request(apiReq("GET", `/api/creation-chat/jobs/${jobId}`, { cookie: cookieB })))
        .status,
    ).toBe(404);
    expect(
      (
        await h.app.request(
          apiReq("POST", `/api/creation-chat/jobs/${jobId}/cancel`, { cookie: cookieB }),
        )
      ).status,
    ).toBe(404);

    const cancelRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${jobId}/cancel`, { cookie: cookieA }),
    );
    expect(cancelRes.status).toBe(200);
    expect(h.ledger.getAvailable()).toBe(50);
    expect(h.ledger.getReserved()).toBe(0);
    expect(h.ledger.calls.at(-1)?.jobId).toBe(created.job.reservationKey);

    // Terminal guard on second cancel
    expect(
      (
        await h.app.request(
          apiReq("POST", `/api/creation-chat/jobs/${jobId}/cancel`, { cookie: cookieA }),
        )
      ).status,
    ).toBe(409);

    // Retry increments attempt and uses fresh reservationKey
    const retryRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${jobId}/retry`, { cookie: cookieA }),
    );
    expect(retryRes.status).toBe(200);
    const retried = (await retryRes.json()) as {
      job: { attempt: number; reservationKey: string; status: string };
    };
    expect(retried.job.attempt).toBe(2);
    expect(retried.job.status).toBe("queued");
    expect(retried.job.reservationKey).toBe(`chat-job:${jobId}:attempt:2`);
    expect(h.ledger.getAvailable()).toBe(40);

    // Delete releases the active retry reservation
    const delRes = await h.app.request(
      apiReq("DELETE", `/api/creation-chat/jobs/${jobId}`, { cookie: cookieA }),
    );
    expect(delRes.status).toBe(200);
    expect(h.ledger.getAvailable()).toBe(50);
    expect(h.ledger.getReserved()).toBe(0);
  });

  it("supports pause/resume/steer control actions", async () => {
    const h = createChatDemoHarness({ initialCredits: 50, defaultJobCredits: 0 });
    const cookieA = await h.cookieFor(OWNER_A);
    const created = (await (
      await h.app.request(
        apiReq("POST", "/api/creation-chat/jobs", {
          body: { projectId: PROJECT_A, idempotencyKey: "k-ctrl", prompt: "Control test" },
          cookie: cookieA,
        }),
      )
    ).json()) as { job: { id: string } };
    const id = created.job.id;

    const pauseRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${id}/control`, {
        body: { action: "pause" },
        cookie: cookieA,
      }),
    );
    expect(pauseRes.status).toBe(200);
    expect(((await pauseRes.json()) as { job: { status: string } }).job.status).toBe("paused");

    const steerRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${id}/control`, {
        body: { action: "steer", instruction: "Make transitions snappier" },
        cookie: cookieA,
      }),
    );
    expect(steerRes.status).toBe(200);

    const resumeRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${id}/control`, {
        body: { action: "resume" },
        cookie: cookieA,
      }),
    );
    expect(resumeRes.status).toBe(200);
    expect(((await resumeRes.json()) as { job: { status: string } }).job.status).toBe("running");
  });

  it("streams bounded SSE events with Last-Event-ID cursor and tenant checks", async () => {
    const h = createChatDemoHarness({ maxSseEvents: 2, defaultJobCredits: 0 });
    const cookieA = await h.cookieFor(OWNER_A);
    const cookieB = await h.cookieFor(OWNER_B);
    const created = (await (
      await h.app.request(
        apiReq("POST", "/api/creation-chat/jobs", {
          body: { projectId: PROJECT_A, idempotencyKey: "k-sse", prompt: "SSE test" },
          cookie: cookieA,
        }),
      )
    ).json()) as { job: { id: string } };
    const jobId = created.job.id;

    h.events.set(jobId, [
      {
        id: "e1",
        jobId,
        ownerId: OWNER_A,
        seq: 1,
        eventType: "progress",
        payloadJson: { pct: 25 },
        createdAtMs: 1,
      },
      {
        id: "e2",
        jobId,
        ownerId: OWNER_A,
        seq: 2,
        eventType: "progress",
        payloadJson: { pct: 50 },
        createdAtMs: 2,
      },
      {
        id: "e3",
        jobId,
        ownerId: OWNER_A,
        seq: 3,
        eventType: "progress",
        payloadJson: { pct: 75 },
        createdAtMs: 3,
      },
      {
        id: "e4",
        jobId,
        ownerId: OWNER_A,
        seq: 4,
        eventType: "done",
        payloadJson: { pct: 100 },
        createdAtMs: 4,
      },
    ]);

    expect(
      (
        await h.app.request(
          apiReq("GET", `/api/creation-chat/jobs/${jobId}/events`, { cookie: cookieB }),
        )
      ).status,
    ).toBe(404);

    const sseRes = await h.app.request(
      apiReq("GET", `/api/creation-chat/jobs/${jobId}/events?maxEvents=99`, {
        cookie: cookieA,
        headers: { "last-event-id": "e1" },
      }),
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const text = await sseRes.text();
    expect(text).toContain("id: e2");
    expect(text).toContain("id: e3");
    expect(text).not.toContain("id: e1");
    expect(text).not.toContain("id: e4");
  });

  it("lists tenant-scoped project assets and blocks cross-tenant access", async () => {
    const h = createChatDemoHarness();
    const cookieA = await h.cookieFor(OWNER_A);
    const cookieB = await h.cookieFor(OWNER_B);

    const okRes = await h.app.request(
      apiReq("GET", `/api/creation-chat/projects/${PROJECT_A}/assets`, { cookie: cookieA }),
    );
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as { assets: Array<{ id: string }> };
    expect(body.assets.length).toBe(1);

    const crossRes = await h.app.request(
      apiReq("GET", `/api/creation-chat/projects/${PROJECT_A}/assets`, { cookie: cookieB }),
    );
    expect(crossRes.status).toBe(404);
  });

  it("rejects cross-tenant projectId on create with 404 and zero holds", async () => {
    const h = createChatDemoHarness({ initialCredits: 50, defaultJobCredits: 10 });
    const cookieA = await h.cookieFor(OWNER_A);

    const res = await h.app.request(
      apiReq("POST", "/api/creation-chat/jobs", {
        cookie: cookieA,
        body: { projectId: PROJECT_B, idempotencyKey: "cross-proj", prompt: "Should fail" },
      }),
    );
    expect(res.status).toBe(404);
    expect(h.ledger.calls).toHaveLength(0);
    expect(h.ledger.getReserved()).toBe(0);
    expect(h.timeline).toHaveLength(0);
  });

  it("releases retry hold and returns 404 if job disappears before retry update", async () => {
    const h = createChatDemoHarness({ initialCredits: 50, defaultJobCredits: 10 });
    const cookieA = await h.cookieFor(OWNER_A);

    const created = (await (
      await h.app.request(
        apiReq("POST", "/api/creation-chat/jobs", {
          cookie: cookieA,
          body: { projectId: PROJECT_A, idempotencyKey: "race-retry", prompt: "Race test" },
        }),
      )
    ).json()) as { job: { id: string } };
    const jobId = created.job.id;

    // Cancel so job becomes retryable, releasing attempt 1 hold
    expect(
      (
        await h.app.request(
          apiReq("POST", `/api/creation-chat/jobs/${jobId}/cancel`, { cookie: cookieA }),
        )
      ).status,
    ).toBe(200);
    expect(h.ledger.getAvailable()).toBe(50);

    // Simulate concurrent delete between loadJob and updateForOwner during retry
    const origQuery = h.ledger.sql.query.bind(h.ledger.sql);
    let deletedOnce = false;
    h.ledger.sql.query = async <T>(
      stmt: Parameters<typeof origQuery>[0],
    ): Promise<readonly T[]> => {
      const result = await origQuery<T>(stmt);
      if (!deletedOnce && JSON.stringify(stmt).includes("reserve_credits")) {
        deletedOnce = true;
        h.jobs.delete(jobId);
      }
      return result;
    };

    const retryRes = await h.app.request(
      apiReq("POST", `/api/creation-chat/jobs/${jobId}/retry`, { cookie: cookieA }),
    );
    expect(retryRes.status).toBe(404);
    expect(h.ledger.getAvailable()).toBe(50);
    expect(h.ledger.getReserved()).toBe(0);
    expect(h.ledger.calls.at(-1)).toMatchObject({
      op: "release",
      jobId: `chat-job:${jobId}:attempt:2`,
    });
  });
});

describe("T-050 Voice-Led Demo handoff routes", () => {
  it("stores demo handoff manifest in private Wasabi storage and serves owned assets safely", async () => {
    const h = createChatDemoHarness();
    const cookieA = await h.cookieFor(OWNER_A);
    const cookieB = await h.cookieFor(OWNER_B);

    const handoffRes = await h.app.request(
      apiReq("POST", "/api/demo/handoff", {
        cookie: cookieA,
        body: {
          projectId: PROJECT_A,
          title: "Cairo Demo",
          prompt: "Short Cairo teaser",
          scenes: [
            { sceneId: "s1", narration: "Ahlan!", visualQuery: "cairo skyline", durationSec: 5 },
          ],
        },
      }),
    );
    expect(handoffRes.status).toBe(201);
    const handoff = (await handoffRes.json()) as { storageKey: string };
    expect(h.storage.objects.has(handoff.storageKey)).toBe(true);

    const fileName = handoff.storageKey.split("/").pop() ?? "";
    const assetRes = await h.app.request(
      apiReq("GET", `/api/demo/local-asset/${PROJECT_A}/${fileName}`, { cookie: cookieA }),
    );
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
    expect(assetRes.headers.get("x-content-type-options")).toBe("nosniff");

    // Cross-tenant rejected
    expect(
      (
        await h.app.request(
          apiReq("GET", `/api/demo/local-asset/${PROJECT_A}/${fileName}`, { cookie: cookieB }),
        )
      ).status,
    ).toBe(404);

    // Path traversal rejected
    for (const bad of ["..%2Fsecret.json", "..\\secret.json", "foo..bar.json"]) {
      const res = await h.app.request(
        apiReq("GET", `/api/demo/local-asset/${PROJECT_A}/${bad}`, { cookie: cookieA }),
      );
      expect([400, 404]).toContain(res.status);
    }

    // Wrong project ownership on handoff create
    expect(
      (
        await h.app.request(
          apiReq("POST", "/api/demo/handoff", {
            cookie: cookieA,
            body: {
              projectId: PROJECT_B,
              title: "Nope",
              prompt: "Cross tenant",
              scenes: [{ sceneId: "s1", narration: "x", visualQuery: "y", durationSec: 3 }],
            },
          }),
        )
      ).status,
    ).toBe(404);
  });

  it("prepares prompt-first plan, handles TTS & voices safely, and filters SSRF stock URLs", async () => {
    const h = createChatDemoHarness();
    const cookieA = await h.cookieFor(OWNER_A);

    const prepRes = await h.app.request(
      apiReq("POST", "/api/demo/prompt-first/prepare", {
        cookie: cookieA,
        body: { prompt: "Scene one. Scene two. Scene three.", targetDurationSec: 15, maxScenes: 3 },
      }),
    );
    expect(prepRes.status).toBe(200);
    const prep = (await prepRes.json()) as { scenes: unknown[] };
    expect(prep.scenes.length).toBe(3);

    const voicesRes = await h.app.request(
      apiReq("GET", "/api/demo/prompt-first/voices?dialect=ar-EG", { cookie: cookieA }),
    );
    expect(voicesRes.status).toBe(200);
    expect(((await voicesRes.json()) as { voices: unknown[] }).voices.length).toBe(1);

    const ttsRes = await h.app.request(
      apiReq("POST", "/api/demo/prompt-first/tts", {
        cookie: cookieA,
        body: { voiceId: "egy-narrator-1", text: "Hello Cairo" },
      }),
    );
    expect(ttsRes.status).toBe(200);
    expect(((await ttsRes.json()) as { audioBase64: string }).audioBase64.length).toBeGreaterThan(
      0,
    );

    const stockRes = await h.app.request(
      apiReq("POST", "/api/demo/stock-media", {
        cookie: cookieA,
        body: { query: "nile sunset", kind: "video" },
      }),
    );
    expect(stockRes.status).toBe(200);
    const stock = (await stockRes.json()) as { items: Array<{ id: string }> };
    expect(stock.items.map((i) => i.id)).toEqual(["st-ok"]);

    // Safe error handling when TTS throws
    const failH = createChatDemoHarness({ failTts: true });
    const failCookie = await failH.cookieFor(OWNER_A);
    const failRes = await failH.app.request(
      apiReq("POST", "/api/demo/prompt-first/tts", {
        cookie: failCookie,
        body: { voiceId: "egy-narrator-1", text: "Hello" },
      }),
    );
    expect(failRes.status).toBe(502);
    expect(await failRes.text()).not.toContain("secret vendor stack trace");
  });
});
