import { z } from "zod";
import { SafeIdentifierSchema } from "./schemas";

/** Wire response schema for Anthropic-compatible `/v1/messages` endpoints. */
export const AnthropicMessageResponseSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  model: z.string().min(1).max(128),
  stop_reason: z.string().nullable().optional(),
  content: z
    .array(
      z.object({
        type: z.string(),
        text: z.string().optional(),
      }),
    )
    .min(1),
  usage: z.object({
    input_tokens: z.number().int().min(0),
    output_tokens: z.number().int().min(0),
    cache_read_input_tokens: z.number().int().min(0).optional(),
    cache_creation_input_tokens: z.number().int().min(0).optional(),
  }),
});

export type AnthropicMessageResponse = z.infer<typeof AnthropicMessageResponseSchema>;

/** Wire response schema for OpenAI-compatible `/v1/chat/completions` endpoints. */
export const OpenAiChatResponseSchema = z.object({
  id: z.string().min(1).max(128).optional(),
  model: z.string().min(1).max(128),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable().optional(),
        message: z.object({
          content: z.string().nullable(),
        }),
      }),
    )
    .min(1),
  usage: z.object({
    prompt_tokens: z.number().int().min(0),
    completion_tokens: z.number().int().min(0),
    prompt_tokens_details: z
      .object({
        cached_tokens: z.number().int().min(0).optional(),
      })
      .optional(),
  }),
});

export type OpenAiChatResponse = z.infer<typeof OpenAiChatResponseSchema>;

/** Wire response schema for queue-based Gen-Media job submission. */
export const GenMediaQueueSubmitSchema = z.object({
  job_id: SafeIdentifierSchema,
  status: z.enum(["queued", "running"]).default("queued"),
});

/** Wire response schema for queue-based Gen-Media job polling. */
export const GenMediaQueueStatusSchema = z.object({
  status: z.enum(["queued", "running", "succeeded", "failed", "cancelled"]),
  output_url: z.string().url().optional(),
  output_mime_type: z.string().min(1).max(128).optional(),
  duration_ms: z.number().int().min(0).max(600_000).optional(),
  error: z.string().max(1_024).optional(),
});
