import type { CodeModePlan } from "./code-mode-types";

export class AiApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "AiApiError";
    this.status = status;
  }
}

/** Parses and validates the protected /api/ai/code-mode/plan response. */
export function parseAiPlanResponse(raw: unknown, prompt: string): CodeModePlan | null {
  if (raw === null || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.title !== "string" ||
    typeof record.summary !== "string" ||
    typeof record.planMarkdown !== "string" ||
    typeof record.script !== "string"
  ) {
    return null;
  }
  if (
    record.title.trim().length === 0 ||
    record.planMarkdown.trim().length < 20 ||
    !record.script.includes("createDeltaBundle(")
  ) {
    return null;
  }
  return {
    prompt,
    title: record.title.trim().slice(0, 120),
    summary: record.summary.trim().slice(0, 400),
    markdown: record.planMarkdown.trim().slice(0, 12_000),
    script: record.script.trim().slice(0, 30_000),
  };
}

function errorMessageForStatus(status: number): string {
  if (status === 401) return "Sign in to use the AI API.";
  if (status === 404 || status === 503) {
    return "AI API is not configured. Set AI_API_KEY and AI_MODEL on the edge API.";
  }
  return "The AI API could not create a plan. Try again.";
}

/** Calls the real protected AI API only — no hardcoded/local mock plans. */
export async function requestAiCodeModePlan(
  prompt: string,
  context: string,
): Promise<CodeModePlan> {
  let response: Response;
  try {
    response = await fetch("/api/ai/code-mode/plan", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });
  } catch {
    throw new AiApiError("Could not reach the AI API. Check your connection and try again.");
  }
  if (!response.ok) {
    throw new AiApiError(errorMessageForStatus(response.status), response.status);
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AiApiError("The AI API returned an unreadable response.", response.status);
  }
  const plan = parseAiPlanResponse(payload, prompt);
  if (plan === null) {
    throw new AiApiError("The AI API returned an invalid plan. Try rephrasing your prompt.");
  }
  return plan;
}
