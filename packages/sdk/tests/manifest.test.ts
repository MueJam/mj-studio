import { describe, expect, it } from "vitest";
import {
  CODE_MODE_BASELINE_PROMPT,
  DEFAULT_DISCOVER_LIMIT,
  discover,
  estimatePromptTokens,
  MAX_DISCOVER_LIMIT,
  SDK_SYMBOL_CATALOG,
} from "../src/manifest";

describe("CODE_MODE_BASELINE_PROMPT token gate", () => {
  it("stays strictly within the 1,000-token CI budget under both estimators", () => {
    const estimated = estimatePromptTokens(CODE_MODE_BASELINE_PROMPT);
    const hardCharCeiling = Math.ceil(CODE_MODE_BASELINE_PROMPT.length / 3);
    expect(estimated).toBeGreaterThan(0);
    expect(estimated).toBeLessThanOrEqual(1_000);
    expect(hardCharCeiling).toBeLessThanOrEqual(1_000);
    expect(estimated).toBeLessThanOrEqual(550);
  });

  it("documents discover, execute modes, 3 direct read helpers, Flicks, and pure generate", () => {
    expect(CODE_MODE_BASELINE_PROMPT).toContain("discover(query)");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("dry_run");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("propose");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("getSummary()");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("getSelection()");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("getPlayheadFrame()");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("705600000");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("BigInt");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("tx.generate(");
    expect(CODE_MODE_BASELINE_PROMPT).toContain("GenerateIntentId");
  });
});

describe("estimatePromptTokens", () => {
  it("returns 0 for empty strings and upper-bounds punctuated identifiers", () => {
    expect(estimatePromptTokens("")).toBe(0);
    expect(estimatePromptTokens("a.b(c,d);")).toBeGreaterThanOrEqual(8);
    expect(estimatePromptTokens("x".repeat(320))).toBe(100);
  });
});

describe("SDK_SYMBOL_CATALOG integrity", () => {
  it("contains unique symbols with valid kind and non-empty signatures", () => {
    const seen = new Set<string>();
    for (const entry of SDK_SYMBOL_CATALOG) {
      expect(seen.has(entry.name)).toBe(false);
      seen.add(entry.name);
      expect(entry.kind === "value" || entry.kind === "type").toBe(true);
      expect(entry.signature.trim().length).toBeGreaterThan(0);
      expect(entry.summary.trim().length).toBeGreaterThan(0);
      expect(entry.keywords.length).toBeGreaterThan(0);
    }
  });

  it("indexes all required Flicks, timeline, read-lens, recipe, intent, and tx exports", () => {
    const names = new Set(SDK_SYMBOL_CATALOG.map((entry) => entry.name));
    const required = [
      "FLICKS_PER_SECOND",
      "MAX_FLICKS_INT53",
      "MIN_FLICKS_INT53",
      "flicks",
      "nonNegativeFlicks",
      "durationFlicks",
      "secondsToFlicks",
      "flicksToSeconds",
      "msToFlicks",
      "frameIndexToFlicks",
      "addFlicks",
      "subFlicks",
      "clipId",
      "trackId",
      "assetSha256",
      "transactionId",
      "generateIntentId",
      "revisionNumber",
      "credits",
      "SDK_VERSION",
      "SCHEMA_VERSION",
      "ExecuteMode",
      "TransactionActor",
      "TrackKind",
      "MediaKind",
      "FitMode",
      "OrphanAnchorPolicy",
      "ColorSpaceId",
      "AspectRatioPreset",
      "GenerateIntentKind",
      "createDefaultTransform",
      "spanDurationFlicks",
      "ISdkTimelineReadView",
      "ISdkSemanticReadView",
      "ICodeModeHost",
      "TranscriptWord",
      "SilenceSpan",
      "ProjectSummary",
      "SelectionSnapshot",
      "PlayheadSnapshot",
      "ClipSpec",
      "SpatialTransform",
      "ContentAnchor",
      "EditingRecipe",
      "BrandKit",
      "GenerateIntent",
      "DEFAULT_CREDIT_RATES",
      "validateGenerateIntent",
      "computeEstimatedCredits",
      "estimateDefaultIntentCredits",
      "utf8ByteLength",
      "validateEditingRecipe",
      "validateBrandKit",
      "TransactionBuilder",
      "createDeltaBundle",
      "canonicalizeJson",
      "validateDeltaBundle",
      "CODE_MODE_BASELINE_PROMPT",
      "SDK_SYMBOL_CATALOG",
      "discover",
      "estimatePromptTokens",
    ];
    for (const symbol of required) {
      expect(names.has(symbol)).toBe(true);
    }
  });
});

describe("discover()", () => {
  it("returns category overview with zero dumped signatures for empty queries", () => {
    const result = discover("");
    expect(result.entries).toHaveLength(0);
    expect(result.totalMatches).toBe(0);
    expect(result.truncated).toBe(false);
    expect(result.categories.length).toBeGreaterThanOrEqual(6);
    const totalCount = result.categories.reduce((acc, cat) => acc + cat.count, 0);
    expect(totalCount).toBe(SDK_SYMBOL_CATALOG.length);
    expect(discover("   ").entries).toHaveLength(0);
  });

  it("returns bounded relevant matches for core Code Mode queries", () => {
    const checks: readonly [string, string][] = [
      ["ducking", "EditingRecipe"],
      ["ripple orphan", "OrphanAnchorPolicy"],
      ["transcript silence", "ISdkSemanticReadView"],
      ["generate intent", "GenerateIntent"],
      ["read lens summary selection", "ISdkTimelineReadView"],
    ];
    for (const [query, expectedSymbol] of checks) {
      const result = discover(query);
      expect(result.entries.length).toBeGreaterThan(0);
      expect(result.entries.length).toBeLessThanOrEqual(DEFAULT_DISCOVER_LIMIT);
      expect(result.entries.length).toBeLessThanOrEqual(MAX_DISCOVER_LIMIT);
      expect(result.entries.some((entry) => entry.name === expectedSymbol)).toBe(true);
    }
  });

  it("clamps limit strictly into [1, MAX_DISCOVER_LIMIT] and supports category filtering", () => {
    const over = discover("flicks", { limit: 999 });
    expect(over.entries.length).toBeLessThanOrEqual(MAX_DISCOVER_LIMIT);
    expect(over.truncated).toBe(over.totalMatches > MAX_DISCOVER_LIMIT);

    const under = discover("flicks", { limit: 0 });
    expect(under.entries.length).toBe(1);

    const filtered = discover("flicks", { category: "timebase", limit: 12 });
    expect(filtered.entries.length).toBeGreaterThan(0);
    for (const entry of filtered.entries) {
      expect(entry.category).toBe("timebase");
    }
  });

  it("is deterministic across repeated invocations", () => {
    const first = discover("generate intent credits", { limit: 10 });
    const second = discover("GENERATE  intent, credits!", { limit: 10 });
    expect(first.entries.map((e) => e.name)).toEqual(second.entries.map((e) => e.name));
  });
});
