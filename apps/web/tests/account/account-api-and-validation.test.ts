import { describe, expect, it, vi } from "vitest";
import { listBrandKits } from "../../src/modules/brand-kits/brand-kits-api";
import {
  MAX_ACCOUNT_IMAGE_BYTES,
  validateAccountImageFile,
} from "../../src/modules/brand-kits/image-upload-guard";
import { isValidHexColor } from "../../src/modules/brand-kits/palette-presets";
import {
  fetchYoutubeOverview,
  isSafeHttpsImageUrl,
  isSafeYouTubeAuthUrl,
  mapOAuthErrorCode,
  sanitizeJobError,
} from "../../src/modules/youtube/youtube-api";

describe("T-067 account API clients & security validation", () => {
  it("guards OAuth ?error= lookup against prototype properties", () => {
    const map = { access_denied: "Cancelled" };
    expect(mapOAuthErrorCode("access_denied", map, "Fallback")).toBe("Cancelled");
    expect(mapOAuthErrorCode("toString", map, "Fallback")).toBe("Fallback");
    expect(mapOAuthErrorCode("constructor", map, "Fallback")).toBe("Fallback");
    expect(mapOAuthErrorCode("__proto__", map, "Fallback")).toBe("Fallback");
  });

  it("allows only clean https: avatar URLs", () => {
    expect(isSafeHttpsImageUrl("https://yt3.ggpht.com/avatar.jpg")).toBe(true);
    expect(isSafeHttpsImageUrl("http://yt3.ggpht.com/avatar.jpg")).toBe(false);
    expect(isSafeHttpsImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpsImageUrl("https://user:pass@yt3.ggpht.com/a.jpg")).toBe(false);
  });
  it("validates YouTube OAuth URLs strictly via URL parser (blocks userinfo/port/protocol spoofing)", () => {
    expect(isSafeYouTubeAuthUrl("https://accounts.google.com/o/oauth2/v2/auth?client_id=abc")).toBe(
      true,
    );
    expect(isSafeYouTubeAuthUrl("https://accounts.google.com@evil.com/o/oauth2")).toBe(false);
    expect(isSafeYouTubeAuthUrl("http://accounts.google.com/o/oauth2")).toBe(false);
    expect(isSafeYouTubeAuthUrl("https://accounts.google.com:8443/o/oauth2")).toBe(false);
    expect(isSafeYouTubeAuthUrl("https://evil.example/accounts.google.com")).toBe(false);
    expect(isSafeYouTubeAuthUrl("not-a-url")).toBe(false);
  });

  it("redacts leaked OAuth tokens from YouTube job errors", () => {
    expect(sanitizeJobError("Token ya29.abc123_def expired")).toBe("Token [redacted] expired");
    expect(sanitizeJobError("client_secret=supersecret")).toBe("[redacted]");
    expect(sanitizeJobError("")).toBeNull();
  });

  it("enforces PNG/WebP and 256 KiB cap on client image pre-check", () => {
    expect(validateAccountImageFile({ type: "image/png", size: 1024 })).toEqual({
      ok: true,
      mimeType: "image/png",
    });
    expect(validateAccountImageFile({ type: "image/webp", size: MAX_ACCOUNT_IMAGE_BYTES })).toEqual(
      {
        ok: true,
        mimeType: "image/webp",
      },
    );
    expect(validateAccountImageFile({ type: "image/svg+xml", size: 100 })).toEqual({
      ok: false,
      reason: "invalid_type",
    });
    expect(validateAccountImageFile({ type: "image/jpeg", size: 100 })).toEqual({
      ok: false,
      reason: "invalid_type",
    });
    expect(validateAccountImageFile({ type: "image/png", size: 0 })).toEqual({
      ok: false,
      reason: "empty",
    });
    expect(
      validateAccountImageFile({ type: "image/png", size: MAX_ACCOUNT_IMAGE_BYTES + 1 }),
    ).toEqual({
      ok: false,
      reason: "too_large",
    });
  });

  it("validates 6-digit hex colors cleanly", () => {
    expect(isValidHexColor("#1D4ED8")).toBe(true);
    expect(isValidHexColor("#fff")).toBe(false);
    expect(isValidHexColor("red")).toBe(false);
  });

  it("maps 404/501/503 responses to truthful unavailable state without throwing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const status of [404, 501, 503]) {
      fetchSpy.mockResolvedValue(new Response("nope", { status }));
      expect(await listBrandKits()).toEqual({ status: "unavailable" });
      expect(await fetchYoutubeOverview()).toEqual({ status: "unavailable" });
    }
    fetchSpy.mockRestore();
  });
});
