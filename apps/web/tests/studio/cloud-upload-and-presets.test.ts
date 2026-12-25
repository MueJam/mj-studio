import { FLICKS_PER_SECOND } from "@muejam/sdk";
import { describe, expect, it, vi } from "vitest";
import {
  upgradeLocalRefsToCloud,
  uploadLocalAssetToCloud,
} from "../../src/modules/studio/runtime-bridge/cloud-upload-client";
import {
  createExportSettingsFromPreset,
  EXPORT_PRESETS,
  validateExportSettings,
} from "../../src/studio-runtime/export/export-presets";

describe("explicit local-first -> cloud upload client & export presets", () => {
  it("runs presign -> direct PUT with progress -> complete and swaps matching timeline refs", async () => {
    const calls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url === "/api/upload/presign") {
        return Response.json({
          alreadyUploaded: false,
          uploadUrl: "https://s3.eu-south-1.wasabisys.com/presigned-put",
          r2Key: "studio-uploads/proj-1/abc.mp4",
          requiredHeaders: { "content-type": "video/mp4" },
        });
      }
      if (url === "/api/upload/complete") {
        return Response.json({
          promotionState: "CloudBacked",
          asset: { id: "asset-uuid-1", r2Key: "studio-uploads/proj-1/abc.mp4" },
        });
      }
      return Response.json({}, { status: 404 });
    });

    const progressEvents: number[] = [];
    const putMock = vi.fn(
      async (
        _url: string,
        _blob: Blob,
        _headers: Readonly<Record<string, string>>,
        onProgress?: (p: { loadedBytes: number; totalBytes: number; percent: number }) => void,
      ) => {
        onProgress?.({ loadedBytes: 5, totalBytes: 10, percent: 50 });
        onProgress?.({ loadedBytes: 10, totalBytes: 10, percent: 100 });
        return 200;
      },
    );

    const blob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "video/mp4" });
    const result = await uploadLocalAssetToCloud({
      projectId: "33333333-3333-4333-8333-333333333333",
      blob,
      mediaType: "video",
      contentType: "video/mp4",
      onProgress: (p) => progressEvents.push(p.percent),
      fetchImpl: fetchMock as typeof fetch,
      putImpl: putMock,
    });

    expect(calls).toEqual(["/api/upload/presign", "/api/upload/complete"]);
    expect(progressEvents).toEqual([50, 100]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.cloudProxyUrl).toBe("/api/asset-proxy/asset-uuid-1");

    const updated = upgradeLocalRefsToCloud(
      {
        "clip-1": { localMediaId: "loc-1", url: "blob:local-1", storageMode: "local" as const },
        "clip-2": { localMediaId: "loc-2", url: "blob:local-2", storageMode: "local" as const },
      },
      "loc-1",
      result.cloudProxyUrl,
      false,
    );
    expect(updated["clip-1"]?.storageMode).toBe("cloud");
    expect(updated["clip-1"]?.url).toBe("/api/asset-proxy/asset-uuid-1");
    expect(updated["clip-2"]?.storageMode).toBe("local");
    expect(updated["clip-2"]?.url).toBe("blob:local-2");
  });

  it("validates every export preset (including portrait 4:5, 720p30, and social 16:9)", () => {
    for (const preset of EXPORT_PRESETS) {
      const settings = createExportSettingsFromPreset(preset.id);
      const res = validateExportSettings(settings, 10 * FLICKS_PER_SECOND);
      expect(res.ok, `preset ${preset.id} failed validation`).toBe(true);
    }
  });
});
