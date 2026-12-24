import type { Hono } from "hono";
import type { EdgeEnv } from "../middleware/types";

export const HEALTH_PUBLIC_ROUTES = [
  { method: "GET", path: "/api/health", kind: "custom" },
  { method: "GET", path: "/api/health/deep", kind: "custom" },
] as const;

export interface HealthProbe {
  readonly name: string;
  check(): Promise<boolean>;
}

export interface HealthRouteOptions {
  readonly probes?: readonly HealthProbe[];
  readonly nowFn?: () => number;
  readonly probeTimeoutMs?: number;
}

const DEFAULT_PROBE_TIMEOUT_MS = 3_000;

async function runSingleProbe(
  probe: HealthProbe,
  timeoutMs: number,
): Promise<{ readonly ok: boolean; readonly latencyMs: number }> {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ok = await Promise.race([
      probe.check(),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return { ok: ok === true, latencyMs: Math.max(0, Date.now() - started) };
  } catch {
    return { ok: false, latencyMs: Math.max(0, Date.now() - started) };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function healthJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function registerHealthRoutes(app: Hono<EdgeEnv>, options: HealthRouteOptions = {}): void {
  const nowFn = options.nowFn ?? (() => Date.now());
  const timeoutMs = options.probeTimeoutMs ?? DEFAULT_PROBE_TIMEOUT_MS;
  const probes = options.probes ?? [];

  app.get("/api/health", () =>
    healthJson(200, {
      ok: true,
      service: "muejam-edge-api",
      timestampMs: nowFn(),
    }),
  );

  app.get("/api/health/deep", async () => {
    const results: Record<string, { ok: boolean; latencyMs: number }> = {};
    const entries = await Promise.all(
      probes.map(async (probe) => [probe.name, await runSingleProbe(probe, timeoutMs)] as const),
    );
    let allOk = true;
    for (const [name, result] of entries) {
      results[name] = result;
      if (!result.ok) allOk = false;
    }
    return healthJson(allOk ? 200 : 503, {
      ok: allOk,
      service: "muejam-edge-api",
      timestampMs: nowFn(),
      checks: results,
    });
  });
}
