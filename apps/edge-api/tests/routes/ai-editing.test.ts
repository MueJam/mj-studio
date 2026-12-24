import { describe, expect, it } from "vitest";
import { FLICKS_PER_SECOND } from "../../../../packages/sdk/src/index";
import { createAccessCookieHeader } from "../security/helpers";
import {
  createAiEditingHarness,
  OTHER_PROJECT_ID,
  OWNER_A,
  OWNER_B,
  PROJECT_ID,
  postJson,
} from "./ai-editing-harness";

const ALL_PATHS: readonly string[] = [
  "/api/ai/editing/analyze-plan",
  "/api/ai/editing/apply-suggestion",
  "/api/ai/editing/undo-suggestion",
  "/api/ai/editing/post-render-review",
  "/api/ai/editing/post-render-repair",
  "/api/ai/editing/search-assets",
  "/api/ai/editing/search-candidates",
  "/api/ai/editing/search-sfx",
  "/api/ai/editing/import-stock-asset",
  "/api/ai/editing/import-sfx-asset",
  "/api/ai/editing/generate-image",
  "/api/ai/editing/preview-sfx",
  "/api/ai/editing/text",
  "/api/ai/editing/correct-transcript",
  "/api/ai/editing/suggest",
  "/api/ai/editing/suggest-title",
  "/api/ai/captions/design-plan",
  "/api/ai/captions/apply-design",
  "/api/ai/motion-graphics",
  "/api/ai/analyze-transcript",
  "/api/ai/content-audit",
  "/api/ai/audit-feedback",
  "/api/ai/rewrite-script",
  "/api/ai/thumbnail/brief",
  "/api/kimi",
  "/api/ai-demo",
];

describe("T-049 AI editing, captions, motion, audit, thumbnail & compat routes", () => {
  it("denies unauthenticated requests on all 26 endpoints with 401", async () => {
    const { app } = createAiEditingHarness();
    for (const path of ALL_PATHS) {
      const res = await app.fetch(postJson(path, {}));
      expect(res.status, path).toBe(401);
    }
  });

  it("compiles editing plans to Flicks-exact DeltaBundles and enforces cross-tenant ownership", async () => {
    const { app, secCfg, clock, ledger } = createAiEditingHarness();
    const cookieA = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });
    const cookieB = await createAccessCookieHeader(secCfg, { sub: OWNER_B, nowMs: clock.now() });

    const planRes = await app.fetch(
      postJson(
        "/api/ai/editing/analyze-plan",
        { projectId: PROJECT_ID, baseRev: 3, prompt: "Trim intro" },
        cookieA,
      ),
    );
    expect(planRes.status).toBe(200);
    const planJson = (await planRes.json()) as {
      suggestions: Array<{
        id: string;
        deltaBundle: {
          baseRev: number;
          transactions: Array<{
            ops: Array<{ op: string; durationFlicks: number; sourceInFlicks: number }>;
          }>;
        };
      }>;
    };
    const suggestion = planJson.suggestions[0];
    expect(suggestion).toBeDefined();
    expect(suggestion?.deltaBundle.baseRev).toBe(3);
    const op = suggestion?.deltaBundle.transactions[0]?.ops[0];
    expect(op?.op).toBe("trim_clip");
    expect(op?.durationFlicks).toBe(2 * FLICKS_PER_SECOND);
    expect(op?.sourceInFlicks).toBe(0.5 * FLICKS_PER_SECOND);
    expect(ledger.getReserved()).toBe(0);

    // Cross-tenant apply/undo denied
    const crossOwner = await app.fetch(
      postJson("/api/ai/editing/apply-suggestion", { suggestionId: suggestion?.id }, cookieB),
    );
    expect(crossOwner.status).toBe(404);

    // Wrong project denied
    const wrongProj = await app.fetch(
      postJson(
        "/api/ai/editing/apply-suggestion",
        { suggestionId: suggestion?.id, projectId: OTHER_PROJECT_ID },
        cookieA,
      ),
    );
    expect(wrongProj.status).toBe(403);

    // Owner apply + undo succeed
    const applyRes = await app.fetch(
      postJson("/api/ai/editing/apply-suggestion", { suggestionId: suggestion?.id }, cookieA),
    );
    expect(applyRes.status).toBe(200);
    const undoRes = await app.fetch(
      postJson("/api/ai/editing/undo-suggestion", { suggestionId: suggestion?.id }, cookieA),
    );
    expect(undoRes.status).toBe(200);

    // Post-render review + repair
    const revRes = await app.fetch(
      postJson(
        "/api/ai/editing/post-render-review",
        { projectId: PROJECT_ID, renderAssetId: "r-1" },
        cookieA,
      ),
    );
    expect(revRes.status).toBe(200);
    const repRes = await app.fetch(
      postJson(
        "/api/ai/editing/post-render-repair",
        { projectId: PROJECT_ID, baseRev: 4, issueIds: ["iss-1"] },
        cookieA,
      ),
    );
    expect(repRes.status).toBe(200);
    const repJson = (await repRes.json()) as {
      deltaBundle: { transactions: Array<{ ops: Array<{ startFlicks: number }> }> };
    };
    expect(repJson.deltaBundle.transactions[0]?.ops[0]?.startFlicks).toBe(FLICKS_PER_SECOND);
    expect(ledger.getReserved()).toBe(0);
  });

  it("releases credit holds on planner failure and DB persist failure", async () => {
    const failPlan = createAiEditingHarness({ failPlanner: true, initialCredits: 20 });
    const cookie1 = await createAccessCookieHeader(failPlan.secCfg, {
      sub: OWNER_A,
      nowMs: failPlan.clock.now(),
    });
    const res1 = await failPlan.app.fetch(
      postJson("/api/ai/editing/analyze-plan", { projectId: PROJECT_ID, prompt: "fail" }, cookie1),
    );
    expect(res1.status).toBe(502);
    expect(failPlan.ledger.getReserved()).toBe(0);
    expect(failPlan.ledger.getAvailable()).toBe(20);

    const failDb = createAiEditingHarness({ failPersist: true, initialCredits: 20 });
    const cookie2 = await createAccessCookieHeader(failDb.secCfg, {
      sub: OWNER_A,
      nowMs: failDb.clock.now(),
    });
    const res2 = await failDb.app.fetch(
      postJson(
        "/api/ai/editing/analyze-plan",
        { projectId: PROJECT_ID, prompt: "persist fail" },
        cookie2,
      ),
    );
    expect(res2.status).toBe(500);
    expect(failDb.ledger.getReserved()).toBe(0);
    expect(failDb.ledger.getAvailable()).toBe(20);

    const failRepair = createAiEditingHarness({ failRepairCompile: true, initialCredits: 20 });
    const cookie3 = await createAccessCookieHeader(failRepair.secCfg, {
      sub: OWNER_A,
      nowMs: failRepair.clock.now(),
    });
    const res3 = await failRepair.app.fetch(
      postJson(
        "/api/ai/editing/post-render-repair",
        { projectId: PROJECT_ID, baseRev: 2, issueIds: ["iss-1"] },
        cookie3,
      ),
    );
    expect(res3.status).toBe(502);
    expect(failRepair.ledger.getReserved()).toBe(0);
    expect(failRepair.ledger.getAvailable()).toBe(20);
    expect([...failRepair.ledger.holds.values()].every((h) => h.status === "released")).toBe(true);

    const deniedProj = createAiEditingHarness({ denyProject: true, initialCredits: 20 });
    const cookie4 = await createAccessCookieHeader(deniedProj.secCfg, {
      sub: OWNER_A,
      nowMs: deniedProj.clock.now(),
    });
    for (const [path, body] of [
      ["/api/ai/editing/analyze-plan", { projectId: PROJECT_ID, prompt: "nope" }],
      ["/api/ai/editing/post-render-review", { projectId: PROJECT_ID, renderAssetId: "r-1" }],
      ["/api/ai/editing/post-render-repair", { projectId: PROJECT_ID, issueIds: ["iss-1"] }],
    ] as const) {
      const r = await deniedProj.app.fetch(postJson(path, body, cookie4));
      expect(r.status, path).toBe(404);
    }
    expect(deniedProj.ledger.holds.size).toBe(0);
  });

  it("enforces HTTPS allowlist SSRF blocking and redirectPolicy=error on stock/SFX imports", async () => {
    const { app, secCfg, clock, ingestCalls, previewCalls, ledger } = createAiEditingHarness();
    const cookie = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });

    // Search filters out unsafe URLs
    const searchRes = await app.fetch(
      postJson("/api/ai/editing/search-assets", { query: "city", kind: "video" }, cookie),
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as { items: Array<{ id: string }> };
    expect(searchJson.items.map((i) => i.id)).toEqual(["ok-1"]);

    const candRes = await app.fetch(
      postJson(
        "/api/ai/editing/search-candidates",
        { slots: [{ slotId: "s1", query: "city" }] },
        cookie,
      ),
    );
    expect(candRes.status).toBe(200);

    const sfxRes = await app.fetch(
      postJson("/api/ai/editing/search-sfx", { query: "whoosh" }, cookie),
    );
    expect(sfxRes.status).toBe(200);

    const badUrls = [
      "http://images.pexels.com/a.jpg",
      "https://localhost/a.mp4",
      "https://127.0.0.1/a.mp4",
      "https://169.254.169.254/latest/meta-data",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "https://evil.example/a.mp4",
    ];
    for (const url of badUrls) {
      const r1 = await app.fetch(
        postJson(
          "/api/ai/editing/import-stock-asset",
          { projectId: PROJECT_ID, sourceUrl: url, kind: "video" },
          cookie,
        ),
      );
      expect(r1.status, url).toBe(400);
      const r2 = await app.fetch(
        postJson(
          "/api/ai/editing/import-sfx-asset",
          { projectId: PROJECT_ID, sourceUrl: url },
          cookie,
        ),
      );
      expect(r2.status, url).toBe(400);
      const r3 = await app.fetch(
        postJson("/api/ai/editing/preview-sfx", { sourceUrl: url }, cookie),
      );
      expect(r3.status, url).toBe(400);
    }

    const okImport = await app.fetch(
      postJson(
        "/api/ai/editing/import-stock-asset",
        { projectId: PROJECT_ID, sourceUrl: "https://videos.pexels.com/clip.mp4", kind: "video" },
        cookie,
      ),
    );
    expect(okImport.status).toBe(201);
    expect(ingestCalls[0]).toEqual({
      sourceUrl: "https://videos.pexels.com/clip.mp4",
      redirectPolicy: "error",
      kind: "video",
    });

    const okSfx = await app.fetch(
      postJson(
        "/api/ai/editing/import-sfx-asset",
        { projectId: PROJECT_ID, sourceUrl: "https://cdn.pixabay.com/sfx.mp3" },
        cookie,
      ),
    );
    expect(okSfx.status).toBe(201);

    const preview = await app.fetch(
      postJson(
        "/api/ai/editing/preview-sfx",
        { sourceUrl: "https://cdn.pixabay.com/sfx.mp3" },
        cookie,
      ),
    );
    expect(preview.status).toBe(200);
    expect(previewCalls[0]).toEqual({
      sourceUrl: "https://cdn.pixabay.com/sfx.mp3",
      redirectPolicy: "error",
    });

    const genImg = await app.fetch(
      postJson(
        "/api/ai/editing/generate-image",
        { projectId: PROJECT_ID, prompt: "Desert sunrise" },
        cookie,
      ),
    );
    expect(genImg.status).toBe(201);
    expect(ledger.getReserved()).toBe(0);
  });

  it("handles editing text, captions, motion graphics, audit, thumbnail brief & compat endpoints", async () => {
    const { app, secCfg, clock, ledger } = createAiEditingHarness();
    const cookie = await createAccessCookieHeader(secCfg, { sub: OWNER_A, nowMs: clock.now() });

    expect(
      (
        await app.fetch(
          postJson("/api/ai/editing/text", { text: "hi", instruction: "polish" }, cookie),
        )
      ).status,
    ).toBe(200);
    const corr = await app.fetch(
      postJson(
        "/api/ai/editing/correct-transcript",
        { segments: [{ id: "1", startMs: 0, endMs: 1_000, text: "hello" }] },
        cookie,
      ),
    );
    expect(corr.status).toBe(200);
    const corrJson = (await corr.json()) as { segments: Array<{ endFlicks: number }> };
    expect(corrJson.segments[0]?.endFlicks).toBe(FLICKS_PER_SECOND);

    expect(
      (
        await app.fetch(
          postJson("/api/ai/editing/suggest", { projectId: PROJECT_ID, prompt: "cuts" }, cookie),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.fetch(
          postJson("/api/ai/editing/suggest-title", { summary: "AI video editing" }, cookie),
        )
      ).status,
    ).toBe(200);

    expect(
      (
        await app.fetch(
          postJson(
            "/api/ai/captions/design-plan",
            { projectId: PROJECT_ID, prompt: "bold arabic" },
            cookie,
          ),
        )
      ).status,
    ).toBe(200);
    const applyCap = await app.fetch(
      postJson(
        "/api/ai/captions/apply-design",
        { projectId: PROJECT_ID, templateId: "bold-pop" },
        cookie,
      ),
    );
    expect(applyCap.status).toBe(200);

    const mg = await app.fetch(
      postJson(
        "/api/ai/motion-graphics",
        { projectId: PROJECT_ID, prompt: "lower third", startMs: 1_000, durationMs: 3_000 },
        cookie,
      ),
    );
    expect(mg.status).toBe(200);
    const mgJson = (await mg.json()) as {
      motionGraphic: { startFlicks: number; durationFlicks: number };
    };
    expect(mgJson.motionGraphic.startFlicks).toBe(FLICKS_PER_SECOND);
    expect(mgJson.motionGraphic.durationFlicks).toBe(3 * FLICKS_PER_SECOND);

    expect(
      (await app.fetch(postJson("/api/ai/analyze-transcript", { transcript: "Welcome!" }, cookie)))
        .status,
    ).toBe(200);
    expect(
      (
        await app.fetch(
          postJson(
            "/api/ai/content-audit",
            { projectId: PROJECT_ID, transcript: "Welcome!" },
            cookie,
          ),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await app.fetch(
          postJson("/api/ai/audit-feedback", { auditId: "aud-1", rating: "helpful" }, cookie),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await app.fetch(
          postJson("/api/ai/rewrite-script", { script: "Hello", goal: "Shorter" }, cookie),
        )
      ).status,
    ).toBe(200);

    const brief = await app.fetch(
      postJson(
        "/api/ai/thumbnail/brief",
        { title: "Demo", summary: "Summary", presetId: "youtube-landscape" },
        cookie,
      ),
    );
    expect(brief.status).toBe(200);

    expect(
      (
        await app.fetch(
          postJson("/api/kimi", { messages: [{ role: "user", content: "hi" }] }, cookie),
        )
      ).status,
    ).toBe(200);
    expect((await app.fetch(postJson("/api/ai-demo", { prompt: "test" }, cookie))).status).toBe(
      200,
    );
    expect(ledger.getReserved()).toBe(0);
  });
});
