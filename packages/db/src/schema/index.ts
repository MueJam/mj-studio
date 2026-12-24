import { authAccounts, authSessions, authUsers, authVerifications } from "./auth";
import { aiJobs, creditLedger, subscriptions, userWallets } from "./billing";
import { brandKits, recipes } from "./creative";
import {
  aiJobStatusEnum,
  assetMediaTypeEnum,
  billingPeriodEnum,
  colorSpaceEnum,
  creditLedgerStatusEnum,
  planTierEnum,
  subscriptionStatusEnum,
} from "./enums";
import { sessions, users, workspaces } from "./identity";
import { projectAssets, projects, projectTxLog } from "./projects";

/** Complete `P0` Drizzle schema registry (`12` tables + `7` enums; zero `P1`/`P2` tables). */
export const muejamSchema = {
  planTierEnum,
  billingPeriodEnum,
  subscriptionStatusEnum,
  creditLedgerStatusEnum,
  colorSpaceEnum,
  assetMediaTypeEnum,
  aiJobStatusEnum,
  users,
  sessions,
  authUsers,
  authSessions,
  authAccounts,
  authVerifications,
  workspaces,
  projects,
  projectTxLog,
  projectAssets,
  brandKits,
  recipes,
  subscriptions,
  userWallets,
  creditLedger,
  aiJobs,
} as const;

export { sql } from "drizzle-orm";
export { extractDrizzleRows } from "../ledger/sql-runner";
export {
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
  betterAuthSchema,
} from "./auth";
export { aiJobs, creditLedger, subscriptions, userWallets } from "./billing";
export { createDb, type MuejamDatabase } from "./client";
export { brandKits, recipes } from "./creative";
export {
  aiJobStatusEnum,
  assetMediaTypeEnum,
  billingPeriodEnum,
  colorSpaceEnum,
  creditLedgerStatusEnum,
  planTierEnum,
  subscriptionStatusEnum,
} from "./enums";
export { sessions, users, workspaces } from "./identity";
export { projectAssets, projects, projectTxLog } from "./projects";
export {
  bytea,
  decodeByteaHex,
  encodeByteaHex,
  formatInt53ToBigintString,
  parseBigintToInt53,
  safeBigintInt53,
} from "./types";
