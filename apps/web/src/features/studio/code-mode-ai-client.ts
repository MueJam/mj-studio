import type { CodeModePlan } from "./code-mode-ai";

interface RemotePlan {
  readonly title: string;
  readonly summary: string;
  readonly planMarkdown: string;
  readonly script: string;
}

function parseRemotePlan(raw: unknown, prompt: string): CodeModePlan | null {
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

/** Calls the protected /api/ai/code-mode/plan endpoint when AI_API is configured; null = fall back locally. */
export async function requestRemoteCodeModePlan(
  prompt: string,
  context: string,
): Promise<CodeModePlan | null> {
  try {
    const res = await fetch("/api/ai/code-mode/plan", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ prompt, context }),
    });
    if (!res.ok) return null;
    return parseRemotePlan(await res.json(), prompt);
  } catch {
    return null;
  }
}
