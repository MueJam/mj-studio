import { type MuejamDatabase, projectAssets, projects } from "@muejam/db";
import { and, eq } from "drizzle-orm";
import type { AssetMediaType } from "./schemas";

export interface ProjectAssetRecord {
  readonly id: string;
  readonly projectId: string;
  readonly ownerId: string;
  readonly sha256: string;
  readonly r2Key: string;
  readonly mediaType: AssetMediaType;
  readonly durationFlicks: number | null;
  readonly masterW: number | null;
  readonly masterH: number | null;
  readonly sizeBytes: number;
  readonly createdAt: Date;
}

export interface InsertVerifiedAssetInput {
  readonly projectId: string;
  readonly ownerId: string;
  readonly sha256: string;
  readonly r2Key: string;
  readonly mediaType: AssetMediaType;
  readonly durationFlicks: number | null;
  readonly masterW: number | null;
  readonly masterH: number | null;
  readonly sizeBytes: number;
}

export interface IMediaRepository {
  projectExistsForOwner(projectId: string, ownerId: string): Promise<boolean>;
  findAssetBySha256(
    ownerId: string,
    projectId: string,
    sha256: string,
  ): Promise<ProjectAssetRecord | null>;
  findAssetById(ownerId: string, assetId: string): Promise<ProjectAssetRecord | null>;
  insertVerifiedAsset(input: InsertVerifiedAssetInput): Promise<ProjectAssetRecord>;
  deleteAsset(ownerId: string, assetId: string): Promise<ProjectAssetRecord | null>;
}

function mapAssetRow(row: typeof projectAssets.$inferSelect): ProjectAssetRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    ownerId: row.ownerId,
    sha256: row.sha256,
    r2Key: row.r2Key,
    mediaType: row.mediaType,
    durationFlicks: row.durationFlicks,
    masterW: row.masterW,
    masterH: row.masterH,
    sizeBytes: row.sizeBytes,
    createdAt: row.createdAt,
  };
}

/** Tenant-scoped Drizzle repository for `projects` and `project_assets` (`REQ-DATA-02/03`). */
export function createDrizzleMediaRepository(db: MuejamDatabase): IMediaRepository {
  return {
    async projectExistsForOwner(projectId, ownerId) {
      const rows = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, projectId), eq(projects.ownerId, ownerId)))
        .limit(1);
      return rows.length > 0;
    },

    async findAssetBySha256(ownerId, projectId, sha256) {
      const rows = await db
        .select()
        .from(projectAssets)
        .where(
          and(
            eq(projectAssets.ownerId, ownerId),
            eq(projectAssets.projectId, projectId),
            eq(projectAssets.sha256, sha256),
          ),
        )
        .limit(1);
      return rows[0] === undefined ? null : mapAssetRow(rows[0]);
    },

    async findAssetById(ownerId, assetId) {
      const rows = await db
        .select()
        .from(projectAssets)
        .where(and(eq(projectAssets.ownerId, ownerId), eq(projectAssets.id, assetId)))
        .limit(1);
      return rows[0] === undefined ? null : mapAssetRow(rows[0]);
    },

    async insertVerifiedAsset(input) {
      // ON CONFLICT DO NOTHING + readback guarantees verified metadata is never silently overwritten.
      const inserted = await db
        .insert(projectAssets)
        .values({
          projectId: input.projectId,
          ownerId: input.ownerId,
          sha256: input.sha256,
          r2Key: input.r2Key,
          mediaType: input.mediaType,
          durationFlicks: input.durationFlicks,
          masterW: input.masterW,
          masterH: input.masterH,
          sizeBytes: input.sizeBytes,
        })
        .onConflictDoNothing({
          target: [projectAssets.ownerId, projectAssets.projectId, projectAssets.sha256],
        })
        .returning();
      if (inserted[0] !== undefined) return mapAssetRow(inserted[0]);
      const existing = await this.findAssetBySha256(input.ownerId, input.projectId, input.sha256);
      if (existing === null) throw new Error("Failed to insert or reload verified asset.");
      return existing;
    },

    async deleteAsset(ownerId, assetId) {
      const deleted = await db
        .delete(projectAssets)
        .where(and(eq(projectAssets.ownerId, ownerId), eq(projectAssets.id, assetId)))
        .returning();
      return deleted[0] === undefined ? null : mapAssetRow(deleted[0]);
    },
  };
}
