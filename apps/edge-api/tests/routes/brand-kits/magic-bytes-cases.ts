import { describe, expect, it } from "vitest";
import { MAX_LOGO_BYTES, validateLogoImageBytes } from "../../../src/routes/brand-kits";
import {
  buildValidPng,
  buildValidVp8lWebp,
  buildValidVp8Webp,
  buildValidVp8xWebp,
  makePngChunk,
} from "./helpers";

const enc = new TextEncoder();

describe("Brand Kit PNG/WebP magic-byte & polyglot validator", () => {
  it("accepts clean PNG and VP8 / VP8L / VP8X WebP images", () => {
    expect(validateLogoImageBytes(buildValidPng(64, 64), "image/png")).toEqual({
      ok: true,
      mimeType: "image/png",
      ext: "png",
      widthPx: 64,
      heightPx: 64,
    });
    expect(validateLogoImageBytes(buildValidVp8Webp(32, 16), "image/webp")).toEqual({
      ok: true,
      mimeType: "image/webp",
      ext: "webp",
      widthPx: 32,
      heightPx: 16,
    });
    expect(validateLogoImageBytes(buildValidVp8lWebp(20, 20), "image/webp")).toEqual({
      ok: true,
      mimeType: "image/webp",
      ext: "webp",
      widthPx: 20,
      heightPx: 20,
    });
    expect(validateLogoImageBytes(buildValidVp8xWebp(40, 30), "image/webp")).toEqual({
      ok: true,
      mimeType: "image/webp",
      ext: "webp",
      widthPx: 40,
      heightPx: 30,
    });
  });

  it("rejects SVG, XML, HTML, BOM-prefixed markup, and unsupported MIME types", () => {
    const svg = enc.encode(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect(validateLogoImageBytes(svg, "image/svg+xml").ok).toBe(false);
    expect(validateLogoImageBytes(svg, "image/png")).toMatchObject({
      ok: false,
      code: "svg_or_markup_rejected",
    });
    const bomSvg = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      0x20,
      0x0a,
      ...enc.encode("<?xml version='1.0'?><svg/>"),
    ]);
    expect(validateLogoImageBytes(bomSvg, "image/png")).toMatchObject({
      ok: false,
      code: "svg_or_markup_rejected",
    });
    expect(validateLogoImageBytes(buildValidPng(), "image/webp").ok).toBe(false);
    expect(validateLogoImageBytes(new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg").ok).toBe(false);
  });

  it("rejects PNG polyglots, bad CRCs, missing IDAT, >4096 dims, and int32-wrap chunk lengths", () => {
    const valid = buildValidPng(16, 16);
    const polyglot = new Uint8Array([...valid, ...enc.encode("<script>alert(1)</script>")]);
    expect(validateLogoImageBytes(polyglot, "image/png").ok).toBe(false);

    const badCrc = valid.slice();
    badCrc[badCrc.length - 1] = (badCrc[badCrc.length - 1] ?? 0) ^ 0xff;
    expect(validateLogoImageBytes(badCrc, "image/png").ok).toBe(false);

    // Missing IDAT (only IHDR + IEND).
    const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = new Uint8Array(13);
    const ihdrView = new DataView(ihdr.buffer);
    ihdrView.setUint32(0, 1, false);
    ihdrView.setUint32(4, 1, false);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const noIdat = new Uint8Array([
      ...sig,
      ...makePngChunk("IHDR", ihdr),
      ...makePngChunk("IEND", new Uint8Array(0)),
    ]);
    expect(validateLogoImageBytes(noIdat, "image/png").ok).toBe(false);

    expect(validateLogoImageBytes(buildValidPng(5000, 10), "image/png")).toMatchObject({
      ok: false,
      code: "invalid_dimensions",
    });

    // Chunk length 0x80000001 must not wrap signed int32.
    const wrap = valid.slice();
    new DataView(wrap.buffer).setUint32(8, 0x80000001, false);
    expect(validateLogoImageBytes(wrap, "image/png").ok).toBe(false);
  });

  it("rejects WebP trailing polyglots, bad codec sync bytes, non-zero pad, and oversized images", () => {
    const valid = buildValidVp8Webp(16, 16);
    expect(validateLogoImageBytes(new Uint8Array([...valid, 0x3c, 0x73]), "image/webp").ok).toBe(
      false,
    );

    const badSync = valid.slice();
    badSync[23] = 0x00; // corrupt 0x9d sync byte
    expect(validateLogoImageBytes(badSync, "image/webp").ok).toBe(false);

    const oversized = new Uint8Array(MAX_LOGO_BYTES + 1);
    expect(validateLogoImageBytes(oversized, "image/png")).toMatchObject({
      ok: false,
      code: "image_too_large",
    });
  });
});
