import { GenerateIntentKind } from "@muejam/sdk";
import { ProviderError } from "./errors";
import { ModelRoutingTableSchema, parseWithProviderError } from "./schemas";
import type {
  ModelQualityTier,
  ModelRouteDecision,
  ModelRouteRequest,
  ModelRoutingTable,
  ProviderCapability,
} from "./types";

const ROUTER_ID = "model-router";

function scopedAllowKey(
  capability: ProviderCapability,
  providerId: string,
  modelId: string,
): string {
  return JSON.stringify([capability, providerId, modelId]);
}

function buildScopedAllowlist(table: ModelRoutingTable): ReadonlySet<string> {
  const allowed = new Set<string>();
  const caps: readonly ProviderCapability[] = ["llm", "tts", "gen_media"];
  const tiers: readonly ModelQualityTier[] = ["fast", "standard", "frontier"];
  for (const cap of caps) {
    for (const tier of tiers) {
      const entry = table.capabilities[cap][tier];
      allowed.add(scopedAllowKey(cap, entry.providerId, entry.modelId));
    }
  }
  for (const extra of table.extraAllowedModels) {
    allowed.add(scopedAllowKey(extra.capability, extra.providerId, extra.modelId));
  }
  return allowed;
}

/** Maps a declarative `@muejam/sdk` `GenerateIntentKind` to its provider capability. */
export function resolveCapabilityForIntent(kind: GenerateIntentKind): ProviderCapability {
  switch (kind) {
    case GenerateIntentKind.CaptionTranslate:
      return "llm";
    case GenerateIntentKind.VoiceoverTts:
      return "tts";
    case GenerateIntentKind.BrollVideo:
    case GenerateIntentKind.ImageAsset:
    case GenerateIntentKind.MusicBed:
    case GenerateIntentKind.SfxClip:
      return "gen_media";
  }
}

export interface ModelRouter {
  resolveRoute(request: ModelRouteRequest): ModelRouteDecision;
  getFreeTierLimit(): number;
}

function assertValidFreeRunCount(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ProviderError({
      code: "invalid_request",
      providerId: ROUTER_ID,
      retryable: false,
      message: `freeRunsUsedThisMonth must be a non-negative safe integer, got ${value}.`,
    });
  }
}

function resolveFreeRoute(
  table: ModelRoutingTable,
  request: ModelRouteRequest,
): ModelRouteDecision {
  if (request.freeRunsUsedThisMonth >= table.freeTierMaxAiRuns) {
    throw new ProviderError({
      code: "quota_exceeded",
      providerId: ROUTER_ID,
      retryable: false,
      message: `Free-tier monthly AI limit reached (${table.freeTierMaxAiRuns}).`,
    });
  }
  const entry = table.capabilities[request.capability].fast;
  return {
    providerId: entry.providerId,
    modelId: entry.modelId,
    qualityTier: "fast",
    isFreeTierRun: true,
    remainingFreeRuns: table.freeTierMaxAiRuns - request.freeRunsUsedThisMonth - 1,
  };
}

function resolvePaidRoute(
  table: ModelRoutingTable,
  allowlist: ReadonlySet<string>,
  request: ModelRouteRequest,
  selectedTier: ModelQualityTier,
): ModelRouteDecision {
  if (request.modelOverride !== undefined) {
    const key = scopedAllowKey(
      request.capability,
      request.modelOverride.providerId,
      request.modelOverride.modelId,
    );
    if (!allowlist.has(key)) {
      throw new ProviderError({
        code: "model_not_allowed",
        providerId: ROUTER_ID,
        retryable: false,
        message: `Model override is not permitted for capability "${request.capability}" and provider "${request.modelOverride.providerId}".`,
      });
    }
    return {
      providerId: request.modelOverride.providerId,
      modelId: request.modelOverride.modelId,
      qualityTier: selectedTier,
      isFreeTierRun: false,
    };
  }
  const entry = table.capabilities[request.capability][selectedTier];
  return {
    providerId: entry.providerId,
    modelId: entry.modelId,
    qualityTier: selectedTier,
    isFreeTierRun: false,
  };
}

/**
 * Creates a stateless, Zod-validated model router with zero hardcoded vendor model IDs.
 * - Free tier: strictly `llm` only by default, capped at `freeTierMaxAiRuns` (5/mo),
 *   always routed to the configured `fast` low-cost tier (ignores overrides).
 * - Paid tiers: routed via config with overrides scoped to `{ capability, providerId, modelId }`.
 */
export function createModelRouter(rawConfig: unknown): ModelRouter {
  const table = parseWithProviderError(
    ModelRoutingTableSchema,
    rawConfig,
    "invalid_request",
    ROUTER_ID,
    "ModelRoutingTable",
  );
  const allowlist = buildScopedAllowlist(table);

  return {
    getFreeTierLimit: () => table.freeTierMaxAiRuns,
    resolveRoute(request: ModelRouteRequest): ModelRouteDecision {
      assertValidFreeRunCount(request.freeRunsUsedThisMonth);
      const policy = table.plans[request.planTier];
      if (!policy.allowedCapabilities.includes(request.capability)) {
        throw new ProviderError({
          code: "tier_not_permitted",
          providerId: ROUTER_ID,
          retryable: false,
          message: `Plan tier "${request.planTier}" is not permitted to use "${request.capability}".`,
        });
      }
      if (request.planTier === "free") {
        return resolveFreeRoute(table, request);
      }
      const selectedTier: ModelQualityTier = request.preferQuality
        ? policy.qualityTier
        : policy.defaultTier;
      return resolvePaidRoute(table, allowlist, request, selectedTier);
    },
  };
}
