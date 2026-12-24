import type { ILedgerSqlExecutor } from "@muejam/db";
import type { Hono } from "hono";
import type { EdgeEnv } from "../../middleware/types";
import { type IToolsFolderRepository, registerToolsFolderRoutes } from "./folders";
import { type IToolsGenerationRepository, registerToolsGenerationRoutes } from "./generations";
import { type IToolJobRunner, type IToolsJobRepository, registerToolsJobRoutes } from "./jobs";
import { type IStockSearchPort, registerToolsStockRoutes } from "./stock";

export * from "./folders";
export * from "./generations";
export * from "./jobs";
export * from "./stock";

export interface ToolsRouteDeps {
  readonly foldersRepo: IToolsFolderRepository;
  readonly generationsRepo: IToolsGenerationRepository;
  readonly jobsRepo: IToolsJobRepository;
  readonly ledgerExecutor: ILedgerSqlExecutor;
  readonly runner: IToolJobRunner;
  readonly stock: IStockSearchPort;
  readonly nowFn?: () => number;
}

/** Registers all standalone AI Tools Hub endpoints (`/api/tools/*`). */
export function registerToolsRoutes(app: Hono<EdgeEnv>, deps: ToolsRouteDeps): void {
  const nowFn = deps.nowFn ?? Date.now;
  registerToolsFolderRoutes(app, deps.foldersRepo, nowFn);
  registerToolsGenerationRoutes(app, deps.generationsRepo, deps.foldersRepo, nowFn);
  registerToolsJobRoutes(app, {
    jobsRepo: deps.jobsRepo,
    foldersRepo: deps.foldersRepo,
    ledgerExecutor: deps.ledgerExecutor,
    runner: deps.runner,
    nowFn,
  });
  registerToolsStockRoutes(app, deps.stock);
}
