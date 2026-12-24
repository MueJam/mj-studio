import { describe, expect, it } from "vitest";
import {
  AUTHENTICATED_GRAPHQL_OPERATIONS,
  egyptianVoiceRowSchema,
  folderSummarySchema,
  LIST_EGYPTIAN_VOICES_QUERY,
  LIST_MY_FOLDERS_QUERY,
  LIST_MY_TEMPLATES_QUERY,
  LIST_MY_TOOL_GENERATIONS_QUERY,
  LIST_MY_YOUTUBE_CHANNELS_QUERY,
  LIST_MY_YOUTUBE_JOBS_QUERY,
  LIST_PUBLISHED_TEMPLATES_QUERY,
  PUBLIC_RECIPE_OPERATIONS,
  templateSummarySchema,
} from "../src/operations";

describe("GraphQL allowlisted Studio operations (T-041)", () => {
  it("keeps private Studio operations strictly behind authenticated allowlist", () => {
    expect(PUBLIC_RECIPE_OPERATIONS.has("ListPublishedTemplates")).toBe(true);
    expect(PUBLIC_RECIPE_OPERATIONS.has("ListEgyptianVoices")).toBe(true);
    for (const privOp of [
      "ListMyTemplates",
      "ListMyFolders",
      "ListMyToolGenerations",
      "ListMyYoutubeChannels",
      "ListMyYoutubeJobs",
    ]) {
      expect(PUBLIC_RECIPE_OPERATIONS.has(privOp)).toBe(false);
      expect(AUTHENTICATED_GRAPHQL_OPERATIONS.has(privOp)).toBe(true);
    }
  });

  it("exports non-empty GraphQL documents and valid row schemas", () => {
    for (const doc of [
      LIST_PUBLISHED_TEMPLATES_QUERY,
      LIST_MY_TEMPLATES_QUERY,
      LIST_MY_FOLDERS_QUERY,
      LIST_MY_TOOL_GENERATIONS_QUERY,
      LIST_EGYPTIAN_VOICES_QUERY,
      LIST_MY_YOUTUBE_CHANNELS_QUERY,
      LIST_MY_YOUTUBE_JOBS_QUERY,
    ]) {
      expect(doc).toContain("query ");
    }

    expect(
      templateSummarySchema.parse({
        id: "t1",
        name: "Intro",
        category: "promo",
        use_count: 3,
        updated_at: "2026-12-24T00:00:00Z",
      }).use_count,
    ).toBe(3);

    expect(
      folderSummarySchema.parse({
        id: "f1",
        name: "Client A",
        color_token: "amber",
        created_at: "2026-12-24T00:00:00Z",
        updated_at: "2026-12-24T00:00:00Z",
      }).name,
    ).toBe("Client A");

    expect(
      egyptianVoiceRowSchema.parse({
        id: "v1",
        voice_id: "el_cairo_1",
        provider: "elevenlabs",
        display_name_ar: "أحمد",
        display_name_en: "Ahmed",
        dialect: "egyptian_cairo",
        gender: "male",
        style_tags_json: ["warm"],
      }).voice_id,
    ).toBe("el_cairo_1");
  });
});
