import { type MuejamDatabase, recipes } from "@muejam/db";
import { and, desc, eq, or } from "drizzle-orm";
import type { IRecipesRepository, RecipeDto } from "../routes/recipes";

type RecipeRow = typeof recipes.$inferSelect;

function mapRecipe(row: RecipeRow): RecipeDto {
  return {
    slug: row.slug,
    ownerId: row.ownerId,
    name: row.name,
    description: row.description,
    presetJson: (row.presetJson ?? {}) as Readonly<Record<string, unknown>>,
    isPublic: row.isPublic,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** PostgreSQL-backed recipes repository (shared DB behind Hasura). */
export function createDrizzleRecipesRepository(db: MuejamDatabase): IRecipesRepository {
  return {
    async listForOwner(ownerId) {
      const rows = await db
        .select()
        .from(recipes)
        .where(eq(recipes.ownerId, ownerId))
        .orderBy(desc(recipes.updatedAt));
      return rows.map(mapRecipe);
    },

    async findReadable(ownerId, slug) {
      const rows = await db
        .select()
        .from(recipes)
        .where(
          and(eq(recipes.slug, slug), or(eq(recipes.isPublic, true), eq(recipes.ownerId, ownerId))),
        )
        .limit(1);
      return rows[0] === undefined ? null : mapRecipe(rows[0]);
    },

    async create(ownerId, input) {
      const inserted = await db
        .insert(recipes)
        .values({
          slug: input.slug,
          ownerId,
          name: input.name,
          description: input.description,
          presetJson: input.presetJson,
          isPublic: input.isPublic,
        })
        .returning();
      const row = inserted[0];
      if (row === undefined) throw new Error("Failed to insert recipe.");
      return mapRecipe(row);
    },

    async update(ownerId, slug, input) {
      const updated = await db
        .update(recipes)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(recipes.ownerId, ownerId), eq(recipes.slug, slug)))
        .returning();
      return updated[0] === undefined ? null : mapRecipe(updated[0]);
    },

    async remove(ownerId, slug) {
      const deleted = await db
        .delete(recipes)
        .where(and(eq(recipes.ownerId, ownerId), eq(recipes.slug, slug)))
        .returning({ slug: recipes.slug });
      return deleted.length > 0;
    },
  };
}
