import { brandKits, type MuejamDatabase } from "@muejam/db";
import { and, eq } from "drizzle-orm";

export interface BrandKitRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly fontsJson: unknown;
  readonly paletteJson: unknown;
  readonly logoR2Key: string | null;
  readonly logoMimeType: string | null;
  readonly captionPresetJson: unknown;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface CreateBrandKitInput {
  readonly name: string;
  readonly fontsJson: unknown;
  readonly paletteJson: unknown;
  readonly captionPresetJson: unknown;
}

export interface UpdateBrandKitInput {
  readonly name?: string | undefined;
  readonly fontsJson?: unknown;
  readonly paletteJson?: unknown;
  readonly captionPresetJson?: unknown;
}

export interface IBrandKitRepository {
  listByOwner(ownerId: string): Promise<readonly BrandKitRecord[]>;
  findByIdForOwner(brandKitId: string, ownerId: string): Promise<BrandKitRecord | null>;
  create(ownerId: string, input: CreateBrandKitInput): Promise<BrandKitRecord>;
  update(
    brandKitId: string,
    ownerId: string,
    input: UpdateBrandKitInput,
  ): Promise<BrandKitRecord | null>;
  setLogo(
    brandKitId: string,
    ownerId: string,
    logoR2Key: string,
    logoMimeType: "image/png" | "image/webp",
  ): Promise<{
    readonly updated: BrandKitRecord;
    readonly previousLogoR2Key: string | null;
  } | null>;
  delete(brandKitId: string, ownerId: string): Promise<BrandKitRecord | null>;
}

function mapBrandKitRow(row: typeof brandKits.$inferSelect): BrandKitRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    fontsJson: row.fontsJson,
    paletteJson: row.paletteJson,
    logoR2Key: row.logoR2Key,
    logoMimeType: row.logoMimeType,
    captionPresetJson: row.captionPresetJson,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Tenant-scoped Drizzle repository for `brand_kits` (`REQ-DATA-03`). */
export function createDrizzleBrandKitRepository(db: MuejamDatabase): IBrandKitRepository {
  return {
    async listByOwner(ownerId) {
      const rows = await db.select().from(brandKits).where(eq(brandKits.ownerId, ownerId));
      return rows.map(mapBrandKitRow);
    },

    async findByIdForOwner(brandKitId, ownerId) {
      const rows = await db
        .select()
        .from(brandKits)
        .where(and(eq(brandKits.id, brandKitId), eq(brandKits.ownerId, ownerId)))
        .limit(1);
      return rows[0] === undefined ? null : mapBrandKitRow(rows[0]);
    },

    async create(ownerId, input) {
      const inserted = await db
        .insert(brandKits)
        .values({
          ownerId,
          name: input.name,
          fontsJson: input.fontsJson,
          paletteJson: input.paletteJson,
          captionPresetJson: input.captionPresetJson,
        })
        .returning();
      const row = inserted[0];
      if (row === undefined) throw new Error("Failed to insert brand kit.");
      return mapBrandKitRow(row);
    },

    async update(brandKitId, ownerId, input) {
      const patch: Partial<typeof brandKits.$inferInsert> = { updatedAt: new Date() };
      if (input.name !== undefined) patch.name = input.name;
      if (input.fontsJson !== undefined) patch.fontsJson = input.fontsJson;
      if (input.paletteJson !== undefined) patch.paletteJson = input.paletteJson;
      if (input.captionPresetJson !== undefined) patch.captionPresetJson = input.captionPresetJson;
      const updated = await db
        .update(brandKits)
        .set(patch)
        .where(and(eq(brandKits.id, brandKitId), eq(brandKits.ownerId, ownerId)))
        .returning();
      return updated[0] === undefined ? null : mapBrandKitRow(updated[0]);
    },

    async setLogo(brandKitId, ownerId, logoR2Key, logoMimeType) {
      const existing = await this.findByIdForOwner(brandKitId, ownerId);
      if (existing === null) return null;
      const updated = await db
        .update(brandKits)
        .set({ logoR2Key, logoMimeType, updatedAt: new Date() })
        .where(and(eq(brandKits.id, brandKitId), eq(brandKits.ownerId, ownerId)))
        .returning();
      const row = updated[0];
      if (row === null || row === undefined) return null;
      return { updated: mapBrandKitRow(row), previousLogoR2Key: existing.logoR2Key };
    },

    async delete(brandKitId, ownerId) {
      const deleted = await db
        .delete(brandKits)
        .where(and(eq(brandKits.id, brandKitId), eq(brandKits.ownerId, ownerId)))
        .returning();
      return deleted[0] === undefined ? null : mapBrandKitRow(deleted[0]);
    },
  };
}
