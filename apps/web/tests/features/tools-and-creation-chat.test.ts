import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TOOL_IDS, TOOLS_REGISTRY } from "@muejam/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AssetTray,
  appendBoundedEvents,
  buildCreateChatHref,
  buildStudioHref,
  type CreationChatJob,
  CreationChatPage,
  extractStoryboardScenes,
  MAX_CHAT_EVENTS,
  ProjectDetailPage,
  parseSseBlock,
  StoryboardView,
  subscribeJobEvents,
} from "../../src/features/creation-chat";
import { AiDemoPage, buildDemoStudioHref, VoiceDemoPage } from "../../src/features/demo";
import { LocaleProvider } from "../../src/features/i18n";
import {
  buildDefaultToolInput,
  buildStudioProjectHref,
  filterTools,
  GlobalToolsRail,
  TOOL_FIELD_SCHEMAS,
  ToolJobHistory,
  ToolsHubPage,
  ToolWorkspacePage,
} from "../../src/features/tools";
import { listYouTubeChannels, YouTubePage } from "../../src/features/youtube";

const REPO_ROOT = fileURLToPath(new URL("../../../..", import.meta.url));

function wrapLocale(node: React.ReactElement, locale: "en" | "ar" = "en"): string {
  return renderToStaticMarkup(createElement(LocaleProvider, { locale, children: node }));
}

describe("T-053 AI Tools Hub & 11 Workspaces", () => {
  it("drives GlobalToolsRail and ToolsHubPage directly from TOOLS_REGISTRY (11 tools)", () => {
    expect(TOOLS_REGISTRY).toHaveLength(11);
    expect(TOOL_IDS).toHaveLength(11);

    const railHtml = wrapLocale(createElement(GlobalToolsRail, { activeToolId: "script-writer" }));
    for (const tool of TOOLS_REGISTRY) {
      expect(railHtml).toContain(`data-tool-link="${tool.id}"`);
      expect(railHtml).toContain(`href="${tool.routePath}"`);
    }
    expect(railHtml).toContain('data-hard-nav="studio"');

    const hubHtml = wrapLocale(createElement(ToolsHubPage));
    expect(hubHtml).toContain('data-testid="tools-hub"');
    for (const tool of TOOLS_REGISTRY) {
      expect(hubHtml).toContain(tool.labelEn.replaceAll("&", "&amp;"));
      expect(TOOL_FIELD_SCHEMAS[tool.id]).toBeDefined();
      expect(buildDefaultToolInput(tool.id)).toBeTypeOf("object");
    }
  });

  it("filters tools by category and query (Arabic and English)", () => {
    expect(filterTools(TOOLS_REGISTRY, "audio", "")).toHaveLength(3);
    expect(filterTools(TOOLS_REGISTRY, "all", "auto captions").map((t) => t.id)).toEqual([
      "auto-captions",
    ]);
    expect(filterTools(TOOLS_REGISTRY, "all", "caption").map((t) => t.id)).toContain(
      "auto-captions",
    );
    expect(filterTools(TOOLS_REGISTRY, "all", "السكربت").map((t) => t.id)).toEqual([
      "script-writer",
    ]);
  });

  it("renders all 11 /tools/:toolId workspaces with credit badges and studio hard nav", () => {
    for (const toolId of TOOL_IDS) {
      const html = wrapLocale(createElement(ToolWorkspacePage, { toolId }));
      expect(html).toContain(`data-testid="tool-workspace-${toolId}"`);
      if (toolId === "video-studio") {
        expect(html).toContain('data-hard-nav="studio"');
        expect(html).toContain('href="/studio"');
      } else {
        expect(html).toContain("Estimate credits");
        expect(html).toContain("Run tool");
      }
    }
  });

  it("renders job history add-to-project handoff and hard-nav /studio/:id link", () => {
    const html = wrapLocale(
      createElement(ToolJobHistory, {
        isAr: false,
        onAttachProject: async () => undefined,
        jobs: [
          {
            id: "job-1",
            kind: "script_gen",
            status: "succeeded",
            estimatedCredits: 10,
            actualCredits: 8,
            attachedProjectId: "11111111-1111-4111-8111-111111111111",
            outputJson: { hook: "Hello Cairo" },
            errorCode: null,
            createdAtMs: 1_700_000_000_000,
          },
          {
            id: "job-2",
            kind: "image_gen",
            status: "succeeded",
            estimatedCredits: 25,
            actualCredits: null,
            attachedProjectId: null,
            outputJson: null,
            errorCode: null,
            createdAtMs: 1_700_000_000_001,
          },
        ],
      }),
    );
    expect(html).toContain('href="/studio/11111111-1111-4111-8111-111111111111"');
    expect(html).toContain('data-hard-nav="studio"');
    expect(html).toContain("Add to project");
    expect(buildStudioProjectHref("proj-42")).toBe("/studio/proj-42");
  });
});

describe("T-053 Creation Chat & Project Detail", () => {
  it("parses SSE event blocks and enforces bounded event retention", () => {
    const event = parseSseBlock(
      'id: evt-1\nevent: progress\ndata: {"id":"evt-1","seq":3,"eventType":"progress","payload":{"pct":50},"createdAtMs":100}',
    );
    expect(event).toEqual({
      id: "evt-1",
      seq: 3,
      eventType: "progress",
      payload: { pct: 50 },
      createdAtMs: 100,
    });
    expect(parseSseBlock("id: empty")).toBeNull();

    let list: ReturnType<typeof appendBoundedEvents> = [];
    for (let i = 0; i < MAX_CHAT_EVENTS + 15; i++) {
      list = appendBoundedEvents(list, {
        id: `evt-${i}`,
        seq: i,
        eventType: "step",
        payload: {},
        createdAtMs: i,
      });
    }
    expect(list).toHaveLength(MAX_CHAT_EVENTS);
    expect(list[0]?.id).toBe("evt-15");
    // Deduplicates repeated event IDs
    const first = list[0];
    expect(first).toBeDefined();
    const deduped = first ? appendBoundedEvents(list, first) : list;
    expect(deduped).toHaveLength(MAX_CHAT_EVENTS);
  });

  it("streams SSE events and tears down cleanly via AbortController", async () => {
    const encoder = new TextEncoder();
    const cancelSpy = vi.fn(async () => undefined);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'id: e1\nevent: stage\ndata: {"id":"e1","seq":1,"eventType":"stage","payload":{},"createdAtMs":1}\n\n',
          ),
        );
        controller.close();
      },
      cancel: cancelSpy,
    });
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );

    const received: string[] = [];
    const controller = new AbortController();
    await subscribeJobEvents("job-123", (evt) => received.push(evt.id), controller.signal);
    expect(received).toEqual(["e1"]);
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/api/creation-chat/jobs/job-123/events"),
      expect.objectContaining({ signal: controller.signal }),
    );
    fetchSpy.mockRestore();
  });

  it("extracts storyboard scenes and renders ProjectDetail, CreationChat, Storyboard, and AssetTray", () => {
    const job: CreationChatJob = {
      id: "job-abc",
      projectId: "proj-abc",
      prompt: "Launch reel",
      status: "running",
      attempt: 1,
      reservedCredits: 10,
      configJson: {},
      resultJson: {
        storyboard: [
          { sceneId: "s1", title: "Hook", narration: "Welcome to Muejam", durationSec: 5 },
        ],
      },
      errorMessage: null,
      createdAtMs: 1,
      updatedAtMs: 2,
    };
    const scenes = extractStoryboardScenes(job);
    expect(scenes).toHaveLength(1);

    const detailHtml = wrapLocale(createElement(ProjectDetailPage, { projectId: "proj-abc" }));
    expect(detailHtml).toContain('href="/studio/proj-abc"');
    expect(detailHtml).toContain('data-hard-nav="studio"');
    expect(detailHtml).toContain('href="/projects/proj-abc/create"');

    const chatHtml = wrapLocale(createElement(CreationChatPage, { projectId: "proj-abc" }));
    expect(chatHtml).toContain('data-testid="creation-chat-page"');
    expect(chatHtml).toContain('href="/studio/proj-abc"');

    const sbHtml = wrapLocale(createElement(StoryboardView, { scenes, isAr: false }));
    expect(sbHtml).toContain("Hook");
    expect(sbHtml).toContain("Welcome to Muejam");

    const trayHtml = wrapLocale(
      createElement(AssetTray, {
        projectId: "proj-abc",
        isAr: false,
        assets: [
          {
            id: "asset-1",
            projectId: "proj-abc",
            sha256: "abc",
            mediaType: "video/mp4",
            sizeBytes: 2048,
            durationFlicks: null,
            masterW: 1920,
            masterH: 1080,
            createdAtMs: 1,
          },
        ],
      }),
    );
    expect(trayHtml).toContain("1920x1080");
    expect(buildStudioHref("proj-abc")).toBe("/studio/proj-abc");
    expect(buildCreateChatHref("proj-abc")).toBe("/projects/proj-abc/create");
  });
});

describe("T-053 Demo, YouTube & Lazy Route Wiring", () => {
  it("renders VoiceDemoPage, AiDemoPage, and YouTubePage without leaking tokens", async () => {
    const demoHtml = wrapLocale(createElement(VoiceDemoPage));
    expect(demoHtml).toContain('data-testid="voice-demo-page"');
    expect(demoHtml).toContain('href="/studio"');
    expect(demoHtml).toContain('data-hard-nav="studio"');
    expect(buildDemoStudioHref("p1")).toBe("/studio/p1");

    const aiDemoHtml = wrapLocale(createElement(AiDemoPage));
    expect(aiDemoHtml).toContain('data-testid="ai-demo-page"');

    const ytHtml = wrapLocale(createElement(YouTubePage));
    expect(ytHtml).toContain('data-testid="youtube-page"');
    expect(ytHtml).toContain("Connect YouTube");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          channels: [
            {
              channelId: "UC123456",
              channelTitle: "Muejam Channel",
              thumbnailUrl: null,
              isActive: true,
              accessToken: "ya29.secret-should-be-stripped",
              refreshToken: "1//secret-should-be-stripped",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const channels = await listYouTubeChannels();
    expect(channels[0]).toEqual({
      channelId: "UC123456",
      channelTitle: "Muejam Channel",
      thumbnailUrl: null,
      isActive: true,
      scope: null,
    });
    expect(JSON.stringify(channels)).not.toContain("secret-should-be-stripped");
    fetchSpy.mockRestore();
  });

  it("wires T-053 and T-052 routes lazily with LocaleProvider and zero pushState into /studio", () => {
    const appRootSrc = readFileSync(join(REPO_ROOT, "apps/web/src/routes/app-root.tsx"), "utf8");
    const lazyRoutesSrc = readFileSync(
      join(REPO_ROOT, "apps/web/src/routes/app-lazy-routes.tsx"),
      "utf8",
    );
    const combined = `${appRootSrc}\n${lazyRoutesSrc}`;
    expect(appRootSrc).toContain("Suspense");
    expect(appRootSrc).toContain("LocaleProvider");
    expect(appRootSrc).toContain("parseLocalePath");
    expect(lazyRoutesSrc).toContain("lazy(");
    expect(combined).toContain('"/tools"');
    expect(combined).toContain('"/demo"');
    expect(combined).toContain('"/ai-demo"');
    expect(combined).toContain('"/youtube"');
    expect(combined).toContain('"/checkout"');
    expect(combined).toContain('"/admin/payments"');
    expect(combined).not.toMatch(/pushState\([^)]*\/studio/);
    expect(combined).not.toContain("dangerouslySetInnerHTML");
  });
});
