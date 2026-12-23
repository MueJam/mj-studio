import { describe, expect, it } from "vitest";
import { loadEdgeSecurityConfig } from "../../src/auth/config";
import {
  createPublicRecipeHandler,
  type PublicRecipeSource,
  projectPublicRecipe,
} from "../../src/middleware/public-routes";
import { createEdgeSecurityApp } from "../../src/middleware/security-pipeline";
import { createTestClock, createTestEnv, TEST_APP_ORIGIN, TEST_USER_ID } from "./helpers";

const publicRow: PublicRecipeSource = {
  slug: "public-recipe",
  name: "Public Recipe",
  description: "Safe public projection",
  presetJson: { version: 1 },
  updatedAt: new Date("2026-12-23T12:00:00.000Z"),
  isPublic: true,
  ownerId: TEST_USER_ID,
  internalSecret: "must-not-leak",
};

describe("public recipe projection and handler", () => {
  it("projects only public fields and hides owner/private data", () => {
    const dto = projectPublicRecipe(publicRow);
    expect(Object.keys(dto).sort()).toEqual([
      "description",
      "name",
      "presetJson",
      "slug",
      "updatedAt",
    ]);
    expect(dto.updatedAt).toBe("2026-12-23T12:00:00.000Z");
    expect(JSON.stringify(dto)).not.toContain(TEST_USER_ID);
    expect(JSON.stringify(dto)).not.toContain("must-not-leak");
    expect(() => projectPublicRecipe({ ...publicRow, isPublic: false })).toThrow();
    const { isPublic: _omitted, ...rowWithoutFlag } = publicRow;
    void _omitted;
    expect(() => projectPublicRecipe(rowWithoutFlag)).toThrow();
    expect(() => projectPublicRecipe({ ...publicRow, slug: "Bad Slug" })).toThrow();
  });

  it("serves public fields over the allowlisted route and hides private/missing recipes identically", async () => {
    const clock = createTestClock();
    const config = loadEdgeSecurityConfig(createTestEnv());
    const app = createEdgeSecurityApp({ config, nowFn: clock.now });
    app.get(
      "/api/recipes/:slug",
      createPublicRecipeHandler({
        findPublicBySlug: async (slug) => {
          if (slug === "public-recipe") return publicRow;
          if (slug === "private-recipe") return { ...publicRow, slug, isPublic: false };
          if (slug === "unflagged-recipe") {
            const { isPublic: _omitted, ...withoutFlag } = publicRow;
            void _omitted;
            return { ...withoutFlag, slug };
          }
          return null;
        },
      }),
    );

    const ok = await app.fetch(new Request(`${TEST_APP_ORIGIN}/api/recipes/public-recipe`));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    const body = (await ok.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "description",
      "name",
      "presetJson",
      "slug",
      "updatedAt",
    ]);
    expect(JSON.stringify(body)).not.toContain("must-not-leak");

    const privateResponse = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/recipes/private-recipe`),
    );
    const unflaggedResponse = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/recipes/unflagged-recipe`),
    );
    const missingResponse = await app.fetch(
      new Request(`${TEST_APP_ORIGIN}/api/recipes/missing-recipe`),
    );
    expect(privateResponse.status).toBe(404);
    expect(unflaggedResponse.status).toBe(404);
    expect(missingResponse.status).toBe(404);
    const missingText = await missingResponse.text();
    expect(await privateResponse.text()).toBe(missingText);
    expect(await unflaggedResponse.text()).toBe(missingText);
  });
});
