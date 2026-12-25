import { describe, expect, it } from "vitest";
import { getStudioCopy } from "../../../src/modules/studio/chrome/copy";
import { STUDIO_EXTRA_PANELS } from "../../../src/modules/studio/panels/panel-registry";

function flattenKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj !== "object" || obj === null) return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([key, val]) =>
    flattenKeys(val, prefix ? `${prefix}.${key}` : key),
  );
}

describe("T-070 Studio copy parity & panel registry", () => {
  it("maintains exact EN/AR key parity with non-empty localized copy", () => {
    const en = getStudioCopy("en");
    const ar = getStudioCopy("ar");
    expect(flattenKeys(ar).sort()).toEqual(flattenKeys(en).sort());
    for (const key of flattenKeys(ar)) {
      const parts = key.split(".");
      const val = parts.reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], ar);
      expect(typeof val === "string" && val.trim().length > 0, `ar.${key}`).toBe(true);
    }
  });

  it("registers all 7 lazy extra Studio tool panels", () => {
    expect(STUDIO_EXTRA_PANELS.map((p) => p.id)).toEqual([
      "voice",
      "director",
      "ai-gen",
      "motion",
      "captions",
      "transitions",
      "thumbnail",
    ]);
  });
});
