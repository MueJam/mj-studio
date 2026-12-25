import { TOOL_IDS, TOOLS_REGISTRY } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import {
  buildDefaultToolInput,
  CLOUD_TOOL_JOB_KIND,
  filterTools,
  getCloudToolJobKind,
  isSafePreviewUrl,
  MAX_LOCAL_MEDIA_BYTES,
  matchesToolHistory,
  TOOL_FIELD_SCHEMAS,
  TOOL_STATUS_BY_ID,
  validateLocalMediaFile,
  validateToolInput,
} from "../../src/modules/tools/tool-schemas";
import {
  attachJobToProject,
  buildOutputFilename,
  estimateToolJob,
  listToolJobs,
  runToolJob,
  searchStockMedia,
  type ToolJobRecord,
} from "../../src/modules/tools/tools-api";
import { getToolsCopy } from "../../src/modules/tools/tools-copy";

function makeJob(overrides: Partial<ToolJobRecord> = {}): ToolJobRecord {
  return {
    id: "550e8400-e29b-41d4-a716-446655440010",
    kind: "image_gen",
    status: "succeeded",
    inputJson: { toolId: "ai-image", prompt: "Cairo skyline" },
    outputJson: { text: "done" },
    errorCode: null,
    estimatedCredits: 25,
    actualCredits: 25,
    attachedProjectId: null,
    createdAtMs: 1_700_000_000_000,
    updatedAtMs: 1_700_000_001_000,
    ...overrides,
  };
}

describe("T-066 tool schemas, truth badges, validation, and job isolation", () => {
  it("covers all 11 TOOLS_REGISTRY entries and excludes video-studio from cloud jobs", () => {
    expect(TOOLS_REGISTRY).toHaveLength(11);
    expect(TOOL_STATUS_BY_ID["video-studio"]).toBe("live");
    expect(getCloudToolJobKind("video-studio")).toBeNull();
    expect("video-studio" in CLOUD_TOOL_JOB_KIND).toBe(false);
    for (const id of TOOL_IDS) {
      expect(TOOL_FIELD_SCHEMAS[id]).toBeDefined();
      expect(buildDefaultToolInput(id)).toBeTypeOf("object");
      if (id !== "video-studio") {
        expect(TOOL_STATUS_BY_ID[id]).toBe("beta");
        expect(getCloudToolJobKind(id)).not.toBeNull();
      }
    }
  });

  it("isolates shared ToolJobKind history by inputJson.toolId with legacy fallback", () => {
    const aiImageJob = makeJob({ inputJson: { toolId: "ai-image", prompt: "a" } });
    const thumbJob = makeJob({ inputJson: { toolId: "thumbnail-studio", headline: "b" } });
    const legacyImageJob = makeJob({ inputJson: { prompt: "legacy" } });
    expect(matchesToolHistory(aiImageJob, "ai-image")).toBe(true);
    expect(matchesToolHistory(aiImageJob, "thumbnail-studio")).toBe(false);
    expect(matchesToolHistory(thumbJob, "thumbnail-studio")).toBe(true);
    expect(matchesToolHistory(legacyImageJob, "ai-image")).toBe(true);
    expect(matchesToolHistory(legacyImageJob, "thumbnail-studio")).toBe(true);
  });

  it("filters EN/AR tools, validates inputs/media metadata, and guards stock URLs", () => {
    const copy = getToolsCopy("en");
    expect(filterTools(TOOLS_REGISTRY, "audio", "")).toHaveLength(3);
    expect(filterTools(TOOLS_REGISTRY, "all", "السكربت").map((t) => t.id)).toEqual([
      "script-writer",
    ]);
    expect(validateToolInput("script-writer", { prompt: "  " }, copy).prompt).toBeDefined();
    expect(
      validateToolInput("script-writer", { prompt: "Launch", durationSec: "9999" }, copy)
        .durationSec,
    ).toBeDefined();

    expect(validateLocalMediaFile({ name: "clip.mp4", size: 1024, type: "video/mp4" })).toEqual({
      ok: true,
      reference: "clip.mp4",
    });
    expect(
      validateLocalMediaFile({ name: "malware.exe", size: 10, type: "application/x-msdownload" })
        .ok,
    ).toBe(false);
    expect(
      validateLocalMediaFile({
        name: "huge.wav",
        size: MAX_LOCAL_MEDIA_BYTES + 1,
        type: "audio/wav",
      }).ok,
    ).toBe(false);

    expect(isSafePreviewUrl("https://images.pexels.com/photos/123.jpg")).toBe(true);
    expect(isSafePreviewUrl("https://cdn.pixabay.com/audio/123.mp3")).toBe(true);
    expect(isSafePreviewUrl("https://evil.example.com/a.jpg")).toBe(false);
    expect(isSafePreviewUrl("http://images.pexels.com/a.jpg")).toBe(false);
    expect(isSafePreviewUrl("javascript:alert(1)")).toBe(false);
    expect(buildOutputFilename("script-writer", "550e8400-e29b-41d4")).toMatch(
      /^muejam-script-writer-550e8400\.json$/,
    );
  });

  it("maps API responses, injects toolId in inputJson, and rejects unsafe stock queries", async () => {
    const sent: Record<string, unknown>[] = [];
    const okFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if (init?.body) sent.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return Response.json({ kind: "script_gen", estimatedCredits: 12, job: makeJob() });
    }) as typeof fetch;

    expect(
      (await estimateToolJob("script-writer", { prompt: "hi" }, undefined, okFetch)).kind,
    ).toBe("ok");
    expect((sent[0]?.inputJson as Record<string, unknown>)?.toolId).toBe("script-writer");

    const runRes = await runToolJob("ai-image", { prompt: "cairo" }, undefined, okFetch);
    expect(runRes.kind).toBe("ok");
    expect((sent[1]?.inputJson as Record<string, unknown>)?.toolId).toBe("ai-image");

    const creditFetch = (async () => Response.json({}, { status: 402 })) as typeof fetch;
    expect((await runToolJob("ai-image", { prompt: "x" }, undefined, creditFetch)).kind).toBe(
      "insufficient_credits",
    );

    const failFetch = (async () => Response.json({}, { status: 502 })) as typeof fetch;
    expect((await runToolJob("ai-image", { prompt: "x" }, undefined, failFetch)).kind).toBe(
      "execution_failed",
    );

    const unmountedFetch = (async () => Response.json({}, { status: 404 })) as typeof fetch;
    expect((await listToolJobs(20, 0, unmountedFetch)).kind).toBe("unavailable");

    const abortFetch = (async () => {
      throw new DOMException("Aborted", "AbortError");
    }) as typeof fetch;
    expect((await runToolJob("ai-image", { prompt: "x" }, undefined, abortFetch)).kind).toBe(
      "cancelled",
    );

    expect((await attachJobToProject("job-1", "not-a-uuid", okFetch)).kind).toBe("invalid_input");
    expect(
      (await searchStockMedia({ query: "https://evil.com//x", kind: "sfx" }, undefined, okFetch))
        .kind,
    ).toBe("invalid_input");
  });
});
