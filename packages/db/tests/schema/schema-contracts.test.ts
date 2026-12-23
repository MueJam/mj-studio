import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import {
  aiJobs,
  brandKits,
  creditLedger,
  creditLedgerStatusEnum,
  muejamSchema,
  planTierEnum,
  projectAssets,
  projects,
  projectTxLog,
  recipes,
  sessions,
  subscriptions,
  users,
  userWallets,
  workspaces,
} from "../../src/schema";

const P0_TABLES: readonly PgTable[] = [
  users,
  sessions,
  workspaces,
  projects,
  projectTxLog,
  projectAssets,
  brandKits,
  recipes,
  subscriptions,
  userWallets,
  aiJobs,
  creditLedger,
];

describe("Drizzle P0 schema contracts (REQ-DATA-03)", () => {
  it("exports exactly the 12 P0 tables with zero P1/P2 tables", () => {
    const names = P0_TABLES.map((t) => getTableConfig(t).name).sort();
    expect(names).toEqual([
      "ai_jobs",
      "brand_kits",
      "credit_ledger",
      "project_assets",
      "project_tx_log",
      "projects",
      "recipes",
      "sessions",
      "subscriptions",
      "user_wallets",
      "users",
      "workspaces",
    ]);

    const schemaKeys = Object.keys(muejamSchema);
    expect(schemaKeys).not.toContain("workspaceMembers");
    expect(schemaKeys).not.toContain("reviewLinks");
    expect(schemaKeys).not.toContain("publishedVideos");
    expect(schemaKeys).not.toContain("channelPriors");
  });

  it("defines exact plan_tier and credit_ledger_status enum values", () => {
    expect(planTierEnum.enumValues).toEqual(["free", "creator", "pro", "studio"]);
    expect(creditLedgerStatusEnum.enumValues).toEqual([
      "pending",
      "reserved",
      "settled",
      "released",
      "refunded",
    ]);
  });

  it("indexes every foreign-key column explicitly (PostgreSQL does not auto-index FKs)", () => {
    for (const table of P0_TABLES) {
      const cfg = getTableConfig(table);
      const indexedColSets = [
        ...cfg.indexes.map((idx) => idx.config.columns.map((c) => ("name" in c ? c.name : ""))),
        ...cfg.uniqueConstraints.map((u) => u.columns.map((c) => c.name)),
        ...cfg.primaryKeys.map((p) => p.columns.map((c) => c.name)),
        cfg.columns.filter((c) => c.primary).map((c) => c.name),
      ];
      for (const fk of cfg.foreignKeys) {
        const fkCols = fk.reference().columns.map((c) => c.name);
        const covered = indexedColSets.some(
          (cols) =>
            cols.length >= fkCols.length && fkCols.every((colName, idx) => cols[idx] === colName),
        );
        expect(
          covered,
          `Table "${cfg.name}" FK (${fkCols.join(", ")}) missing leading-prefix index`,
        ).toBe(true);
      }
    }
  });

  it("enforces composite cross-tenant FKs and RESTRICT ledger reservation link", () => {
    const assetsCfg = getTableConfig(projectAssets);
    const hasProjectOwnerFk = assetsCfg.foreignKeys.some((fk) => {
      const ref = fk.reference();
      return (
        ref.columns.map((c) => c.name).join(",") === "project_id,owner_id" &&
        getTableConfig(ref.foreignTable).name === "projects"
      );
    });
    expect(hasProjectOwnerFk).toBe(true);

    const jobsCfg = getTableConfig(aiJobs);
    const hasProjectOwnerWsFk = jobsCfg.foreignKeys.some((fk) => {
      const ref = fk.reference();
      return (
        ref.columns.map((c) => c.name).join(",") === "project_id,owner_id,workspace_id" &&
        getTableConfig(ref.foreignTable).name === "projects"
      );
    });
    expect(hasProjectOwnerWsFk).toBe(true);

    const reservationFk = jobsCfg.foreignKeys.find(
      (fk) =>
        fk
          .reference()
          .columns.map((c) => c.name)
          .join(",") === "reservation_id",
    );
    expect(reservationFk?.onDelete).toBe("restrict");

    const projCfg = getTableConfig(projects);
    const hasWsOwnerFk = projCfg.foreignKeys.some((fk) => {
      const ref = fk.reference();
      return (
        ref.columns.map((c) => c.name).join(",") === "workspace_id,owner_id" &&
        getTableConfig(ref.foreignTable).name === "workspaces"
      );
    });
    expect(hasWsOwnerFk).toBe(true);
  });
});
