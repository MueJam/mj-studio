import { type ILedgerSqlExecutor, releaseExpiredReservations } from "@muejam/db";
import type { Hono } from "hono";
import { timingSafeEqualBytes, utf8Encode } from "../auth/crypto";
import { jsonError, jsonResponse } from "../middleware/http-errors";
import type { EdgeEnv } from "../middleware/types";

export const CRON_PUBLIC_ROUTES = [
  { method: "POST", path: "/api/internal/cron/recover-reservations", kind: "webhook" },
] as const;

export interface InternalCronDeps {
  readonly cronSecret: string;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly batchSize?: number;
}

export function registerInternalCronRoutes(app: Hono<EdgeEnv>, deps: InternalCronDeps): void {
  app.post("/api/internal/cron/recover-reservations", async (c) => {
    const supplied = c.req.header("x-cron-secret") ?? "";
    if (
      deps.cronSecret.length < 16 ||
      !timingSafeEqualBytes(utf8Encode(supplied), utf8Encode(deps.cronSecret))
    ) {
      return jsonError(401, "unauthorized", "Invalid cron secret.");
    }
    const releasedCount = await releaseExpiredReservations(
      deps.ledgerExecutor,
      deps.batchSize ?? 100,
    );
    return jsonResponse(200, { ok: true, releasedCount });
  });
}
