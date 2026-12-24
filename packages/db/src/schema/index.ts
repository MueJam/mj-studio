import { adminAuditLog, adminRoles, manualPaymentSessions } from "./admin";
import { authAccounts, authSessions, authUsers, authVerifications } from "./auth";
import {
  aiJobEvents,
  otpCodes,
  passwordResetTokens,
  projectShares,
  projectVoiceSettings,
  voiceGenerations,
} from "./auth-parity";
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
import {
  aiGenerationJobs,
  aiGenerationOutputs,
  aiToolGenerations,
  creationProductionJobs,
  creativePlanRequests,
  egyptianVoiceCatalog,
  projectBlocks,
  projectFolders,
  templates,
  transcriptJobs,
} from "./studio-parity";
import { youtubeChannels, youtubePublishJobs } from "./youtube";

/** Complete Drizzle schema registry (`12` P0 + `4` Better Auth + `15` Studio parity tables + `7` enums). */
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
  passwordResetTokens,
  otpCodes,
  authUsers,
  authSessions,
  authAccounts,
  authVerifications,
  workspaces,
  projects,
  projectTxLog,
  projectAssets,
  projectShares,
  projectVoiceSettings,
  aiJobEvents,
  voiceGenerations,
  brandKits,
  recipes,
  subscriptions,
  userWallets,
  creditLedger,
  aiJobs,
  adminRoles,
  adminAuditLog,
  manualPaymentSessions,
  projectFolders,
  projectBlocks,
  templates,
  aiToolGenerations,
  aiGenerationJobs,
  aiGenerationOutputs,
  creationProductionJobs,
  creativePlanRequests,
  egyptianVoiceCatalog,
  transcriptJobs,
  youtubeChannels,
  youtubePublishJobs,
} as const;

export { sql } from "drizzle-orm";
export { extractDrizzleRows } from "../ledger/sql-runner";
export { adminAuditLog, adminRoles, manualPaymentSessions } from "./admin";
export {
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
  betterAuthSchema,
} from "./auth";
export {
  aiJobEvents,
  otpCodes,
  passwordResetTokens,
  projectShares,
  projectVoiceSettings,
  voiceGenerations,
} from "./auth-parity";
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
  aiGenerationJobs,
  aiGenerationOutputs,
  aiToolGenerations,
  creationProductionJobs,
  creativePlanRequests,
  egyptianVoiceCatalog,
  projectBlocks,
  projectFolders,
  templates,
  transcriptJobs,
} from "./studio-parity";
export {
  bytea,
  decodeByteaHex,
  encodeByteaHex,
  formatInt53ToBigintString,
  parseBigintToInt53,
  safeBigintInt53,
} from "./types";
export { youtubeChannels, youtubePublishJobs } from "./youtube";
