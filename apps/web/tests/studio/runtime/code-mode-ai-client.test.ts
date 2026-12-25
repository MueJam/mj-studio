import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseAiPlanResponse,
  requestAiCodeModePlan,
} from "../../../src/studio-runtime/extensions/code-mode/code-mode-ai-client";

const VALID_PLAN = {
  title: "3D Title",
  summary: "3D spinning cube title card",
  planMarkdown:
    "# AI Plan\n\n## What I will build\n- A spinning cube\n\n**Approve & build** to continue.",
  script:
    'createDeltaBundle({ bundleId: transactionId("b"), baseRev: revisionNumber(0), mode: ExecuteMode.Propose, transactions: [], components: [] });',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AI API client (real endpoint, no local mock planner)", () => {
  it("parses valid AI API plan responses and rejects malformed ones", () => {
    const parsed = parseAiPlanResponse(VALID_PLAN, "prompt");
    expect(parsed?.title).toBe("3D Title");
    expect(parsed?.script).toContain("createDeltaBundle(");
    expect(parseAiPlanResponse({ ...VALID_PLAN, title: "" }, "prompt")).toBeNull();
    expect(parseAiPlanResponse({ ...VALID_PLAN, script: "console.log(1)" }, "prompt")).toBeNull();
    expect(parseAiPlanResponse(null, "prompt")).toBeNull();
  });

  it("posts prompt + context with credentials and returns the parsed plan", async () => {
    const fetchMock = vi.fn(async () => Response.json(VALID_PLAN));
    vi.stubGlobal("fetch", fetchMock);
    const plan = await requestAiCodeModePlan("build a cube", "1280x720");
    expect(plan.title).toBe("3D Title");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/ai/code-mode/plan",
      expect.objectContaining({
        method: "POST",
        credentials: "include",
        body: JSON.stringify({ prompt: "build a cube", context: "1280x720" }),
      }),
    );
  });

  it("surfaces clear errors for unauthenticated, unconfigured, unreachable and invalid API responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    await expect(requestAiCodeModePlan("p", "c")).rejects.toThrow(/Sign in/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    await expect(requestAiCodeModePlan("p", "c")).rejects.toThrow(/AI API is not configured/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    await expect(requestAiCodeModePlan("p", "c")).rejects.toThrow(/Could not reach the AI API/);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ wrong: true })),
    );
    await expect(requestAiCodeModePlan("p", "c")).rejects.toThrow(/invalid plan/);
  });
});
