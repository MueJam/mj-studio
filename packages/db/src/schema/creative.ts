import { sql } from "drizzle-orm";
import { boolean, check, index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./identity";

export const brandKits = pgTable(
  "brand_kits",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    fontsJson: jsonb("fonts_json").notNull(),
    paletteJson: jsonb("palette_json").notNull(),
    logoR2Key: text("logo_r2_key"),
    logoMimeType: text("logo_mime_type"),
    captionPresetJson: jsonb("caption_preset_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("brand_kits_owner_id_idx").on(t.ownerId),
    // Blocks inline SVG / polyglot logos at DB layer (`REQ-DATA-03`).
    check(
      "brand_kits_logo_mime_chk",
      sql`${t.logoMimeType} IS NULL OR ${t.logoMimeType} IN ('image/png', 'image/webp')`,
    ),
    check("brand_kits_logo_pair_chk", sql`(${t.logoR2Key} IS NULL) = (${t.logoMimeType} IS NULL)`),
  ],
);

export const recipes = pgTable(
  "recipes",
  {
    slug: text("slug").primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    presetJson: jsonb("preset_json").notNull(),
    isPublic: boolean("is_public").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("recipes_owner_id_idx").on(t.ownerId),
    index("recipes_public_slug_idx").on(t.slug).where(sql`${t.isPublic} = true`),
    // Exact parity with `@muejam/sdk` `RECIPE_SLUG_REGEX` and `MAX_RECIPE_PAYLOAD_BYTES`.
    check("recipes_slug_format_chk", sql`${t.slug} ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'`),
    check("recipes_preset_size_chk", sql`octet_length(${t.presetJson}::text) <= 32768`),
  ],
);
