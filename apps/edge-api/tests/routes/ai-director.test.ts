import { describe, expect, it } from "vitest";
import type { DirectorJobRecord } from "../../src/routes/ai/director-jobs";
import { createAccessCookieHeader } from "../security/helpers";
import {
  aiReq,
  buildDirectorTestHarness,
  OWNER_A,
  OWNER_B,
  PROJECT_ID,
} from "./ai-director-harness";

describe("Creative Brain & Scene Director routes (T-048)", () => {
  it("enforces default-deny 401 across endpoints", async () => {
    const { app } = buildDirectorTestHarness();
    expect(
      (await app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", { prompt: "x" }))).status,
    ).toBe(401);
    expect((await app.fetch(aiReq("GET", "/api/ai/director/voices"))).status).toBe(401);
    expect((await app.fetch(aiReq("GET", "/api/ai/director/jobs"))).status).toBe(401);
  });

  it("caches Creative Brain plans by (ownerId + idempotencyKey) and prevents double billing", async () => {
    const { app, secCfg, clock, ledger, getLlmCalls } = buildDirectorTestHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: OWNER_B, nowMs: clock.now() });
    const body = { prompt: "Make a video about Cairo", idempotencyKey: "idem-1" };

    const first = await app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", body, cookieA));
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { idempotentReplay: boolean; plan: unknown };
    expect(firstJson.idempotentReplay).toBe(false);
    expect(getLlmCalls()).toBe(1);

    const replay = await app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", body, cookieA));
    expect(((await replay.json()) as { idempotentReplay: boolean }).idempotentReplay).toBe(true);
    expect(getLlmCalls()).toBe(1);
    expect(ledger.calls.filter((c) => c.op === "reserve")).toHaveLength(1);

    expect(
      (await app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", body, cookieB))).status,
    ).toBe(200);
    expect(getLlmCalls()).toBe(2);
    expect(
      (
        await app.fetch(
          aiReq(
            "POST",
            "/api/ai/creative-brain/plan",
            { prompt: "Other", idempotencyKey: "idem-1" },
            cookieA,
          ),
        )
      ).status,
    ).toBe(409);

    expect(
      (
        await app.fetch(
          aiReq("POST", "/api/ai/creative-brain/resolve-assets", { plan: firstJson.plan }, cookieA),
        )
      ).status,
    ).toBe(200);
    const compiled = await app.fetch(
      aiReq(
        "POST",
        "/api/ai/creative-brain/compile",
        { plan: firstJson.plan, mode: "dry_run" },
        cookieA,
      ),
    );
    expect(compiled.status).toBe(200);
    expect(await compiled.json()).toMatchObject({ sceneCount: 1, bundle: { mode: "dry_run" } });
  });

  it("B2: concurrent loser with same idempotencyKey never releases winner hold", async () => {
    let releaseWinner!: () => void;
    const winnerGate = new Promise<void>((r) => {
      releaseWinner = r;
    });
    const { app, secCfg, clock, ledger } = buildDirectorTestHarness({ planHook: () => winnerGate });
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const body = { prompt: "Concurrent test", idempotencyKey: "race-1" };

    const winnerPromise = app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", body, cookieA));
    await Promise.resolve();
    const loserRes = await app.fetch(aiReq("POST", "/api/ai/creative-brain/plan", body, cookieA));
    expect(loserRes.status).toBe(409);
    expect(ledger.calls.filter((c) => c.op === "release")).toHaveLength(0);
    releaseWinner();
    expect((await winnerPromise).status).toBe(200);
    expect(ledger.getAvailable()).toBe(95);
    expect(ledger.getReserved()).toBe(0);
  });

  it("M2: releases hold without settling when markCompleted or planner fails", async () => {
    const failPersist = buildDirectorTestHarness({ failMarkCompleted: true });
    const cookieA = await createAccessCookieHeader(failPersist.secCfg, {
      sub: OWNER_A,
      nowMs: failPersist.clock.now(),
    });
    const r1 = await failPersist.app.fetch(
      aiReq(
        "POST",
        "/api/ai/creative-brain/plan",
        { prompt: "DB fail", idempotencyKey: "db-1" },
        cookieA,
      ),
    );
    expect(r1.status).toBe(500);
    expect(failPersist.ledger.calls.map((c) => c.op)).toEqual(["reserve", "release"]);
    expect(failPersist.ledger.getAvailable()).toBe(100);

    const failPlan = buildDirectorTestHarness({ shouldFailPlan: true });
    const r2 = await failPlan.app.fetch(
      aiReq(
        "POST",
        "/api/ai/creative-brain/plan",
        { prompt: "LLM fail", idempotencyKey: "llm-1" },
        cookieA,
      ),
    );
    expect(r2.status).toBe(502);
    expect(failPlan.ledger.calls.map((c) => c.op)).toEqual(["reserve", "release"]);
    expect(failPlan.ledger.getAvailable()).toBe(100);
  });

  it("serves Scene Director endpoints and returns 502 on voice catalog failure (m3)", async () => {
    const { app, secCfg, clock } = buildDirectorTestHarness();
    const cookie = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const calls: Array<[string, string, unknown?]> = [
      ["GET", "/api/ai/director/voices"],
      ["POST", "/api/ai/director/analyze-asset", { assetId: "a1", mediaKind: "video" }],
      ["POST", "/api/ai/director/analyze-reference-video", { referenceNotes: "Fast cuts" }],
      ["POST", "/api/ai/director/generate-plan", { prompt: "Promo" }],
      ["POST", "/api/ai/director/generate-scene-image", { sceneId: "s1", prompt: "Sky" }],
      [
        "POST",
        "/api/ai/director/generate-voiceover",
        { sceneId: "s1", voiceId: "egy-01", text: "Hi" },
      ],
    ];
    for (const [m, p, b] of calls) {
      expect((await app.fetch(aiReq(m, p, b, cookie))).status).toBe(200);
    }
    const broken = buildDirectorTestHarness({ failVoices: true });
    expect(
      (await broken.app.fetch(aiReq("GET", "/api/ai/director/voices", undefined, cookie))).status,
    ).toBe(502);
  });

  it("B1 + M1: isolates owners, releases exact hold on cancel/delete, and creates fresh holds on multi-retry", async () => {
    const { app, secCfg, clock, ledger } = buildDirectorTestHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: OWNER_B, nowMs: clock.now() });

    const created = await app.fetch(
      aiReq("POST", "/api/ai/director/jobs", { projectId: PROJECT_ID, prompt: "Direct" }, cookieA),
    );
    expect(created.status).toBe(201);
    const { job } = (await created.json()) as { job: DirectorJobRecord };
    expect(ledger.getAvailable()).toBe(95);

    expect(
      (await app.fetch(aiReq("GET", `/api/ai/director/jobs/${job.id}`, undefined, cookieB))).status,
    ).toBe(404);
    expect(
      (
        await app.fetch(
          aiReq("PATCH", `/api/ai/director/jobs/${job.id}`, { progressPct: 50 }, cookieB),
        )
      ).status,
    ).toBe(404);
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/cancel`, undefined, cookieB)))
        .status,
    ).toBe(404);
    expect(
      (await app.fetch(aiReq("DELETE", `/api/ai/director/jobs/${job.id}`, undefined, cookieB)))
        .status,
    ).toBe(404);

    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/retry`, undefined, cookieA)))
        .status,
    ).toBe(409);

    // Cycle 1: cancel restores exact hold back to 100
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/cancel`, undefined, cookieA)))
        .status,
    ).toBe(200);
    expect(ledger.getAvailable()).toBe(100);
    expect(ledger.getReserved()).toBe(0);
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/cancel`, undefined, cookieA)))
        .status,
    ).toBe(409);

    // Cycle 2: retry creates fresh attempt key and charges 5; cancel restores back to 100
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/retry`, undefined, cookieA)))
        .status,
    ).toBe(200);
    expect(ledger.getAvailable()).toBe(95);
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/cancel`, undefined, cookieA)))
        .status,
    ).toBe(200);
    expect(ledger.getAvailable()).toBe(100);

    // Cycle 3: retry again then delete releases exact hold back to 100
    expect(
      (await app.fetch(aiReq("POST", `/api/ai/director/jobs/${job.id}/retry`, undefined, cookieA)))
        .status,
    ).toBe(200);
    expect(ledger.getAvailable()).toBe(95);
    expect(
      (await app.fetch(aiReq("DELETE", `/api/ai/director/jobs/${job.id}`, undefined, cookieA)))
        .status,
    ).toBe(200);
    expect(ledger.getAvailable()).toBe(100);
    expect(ledger.getReserved()).toBe(0);
  });
});
