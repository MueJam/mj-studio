import { describe, expect, it } from "vitest";
import {
  createMuejamGraphqlClient,
  LIST_PUBLISHED_RECIPES_QUERY,
  listPublishedRecipesSchema,
  MuejamGraphqlError,
  PUBLIC_RECIPE_OPERATIONS,
} from "../src";

describe("@muejam/graphql client", () => {
  it("executes typed GraphQL operations and validates payloads with Zod", async () => {
    const client = createMuejamGraphqlClient({
      endpoint: "/api/graphql",
      fetchImpl: async () =>
        Response.json({
          data: {
            recipes: [
              {
                id: "r1",
                slug: "cut-dead-air",
                title: "Cut dead air",
                description: null,
                preset_json: {},
                created_at: "2026-12-24T00:00:00Z",
              },
            ],
          },
        }),
    });
    expect(PUBLIC_RECIPE_OPERATIONS.has("ListPublishedRecipes")).toBe(true);
    const data = await client.execute({
      operationName: "ListPublishedRecipes",
      query: LIST_PUBLISHED_RECIPES_QUERY,
      schema: listPublishedRecipesSchema,
    });
    expect(data.recipes[0]?.slug).toBe("cut-dead-air");
  });

  it("throws MuejamGraphqlError on GraphQL errors or schema mismatch", async () => {
    const errClient = createMuejamGraphqlClient({
      fetchImpl: async () => Response.json({ errors: [{ message: "denied" }] }),
    });
    await expect(
      errClient.execute({
        operationName: "ListPublishedRecipes",
        query: LIST_PUBLISHED_RECIPES_QUERY,
        schema: listPublishedRecipesSchema,
      }),
    ).rejects.toThrow(MuejamGraphqlError);

    const badSchemaClient = createMuejamGraphqlClient({
      fetchImpl: async () => Response.json({ data: { recipes: "not-an-array" } }),
    });
    await expect(
      badSchemaClient.execute({
        operationName: "ListPublishedRecipes",
        query: LIST_PUBLISHED_RECIPES_QUERY,
        schema: listPublishedRecipesSchema,
      }),
    ).rejects.toThrow(MuejamGraphqlError);
  });
});
