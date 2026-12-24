import { assertSafeInternalPath } from "../../routes/hard-navigation";

export interface DemoVoiceOption {
  readonly voiceId: string;
  readonly displayNameAr: string;
  readonly displayNameEn: string;
  readonly dialect: string;
  readonly gender: "male" | "female" | "neutral";
}

export interface DemoScenePlan {
  readonly sceneId: string;
  readonly index: number;
  readonly narration: string;
  readonly visualQuery: string;
  readonly durationSec: number;
}

export interface DemoPlanResult {
  readonly planId: string;
  readonly aspectRatio: "16:9" | "9:16" | "1:1";
  readonly targetDurationSec: number;
  readonly scenes: readonly DemoScenePlan[];
}

export interface DemoTtsPreview {
  readonly voiceId: string;
  readonly mimeType: "audio/mpeg" | "audio/wav" | "audio/ogg";
  readonly sampleRateHz: number;
  readonly durationMs?: number;
  readonly audioBase64: string;
}

export interface AiDemoResult {
  readonly reply: string;
  readonly demo: true;
}

export function buildDemoStudioHref(projectId?: string | null): string {
  const path =
    projectId && projectId.trim().length > 0
      ? `/studio/${encodeURIComponent(projectId.trim())}`
      : "/studio";
  return assertSafeInternalPath(path);
}

export async function listDemoVoices(): Promise<readonly DemoVoiceOption[]> {
  const response = await fetch("/api/demo/prompt-first/voices", { credentials: "same-origin" });
  if (!response.ok) throw new Error("Failed to load voices.");
  const data = (await response.json()) as { voices?: readonly DemoVoiceOption[] };
  return data.voices ?? [];
}

export async function prepareDemoPlan(
  prompt: string,
  aspectRatio: "16:9" | "9:16" | "1:1" = "16:9",
): Promise<DemoPlanResult> {
  const response = await fetch("/api/demo/prompt-first/prepare", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt, aspectRatio, targetDurationSec: 30, maxScenes: 4 }),
  });
  if (!response.ok) throw new Error("Failed to prepare demo plan.");
  return (await response.json()) as DemoPlanResult;
}

export async function previewDemoTts(voiceId: string, text: string): Promise<DemoTtsPreview> {
  const response = await fetch("/api/demo/prompt-first/tts", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ voiceId, text, outputMimeType: "audio/mpeg" }),
  });
  if (!response.ok) throw new Error("Failed to synthesize TTS preview.");
  return (await response.json()) as DemoTtsPreview;
}

export async function runAiDemo(prompt: string): Promise<AiDemoResult> {
  const response = await fetch("/api/ai-demo", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt }),
  });
  if (!response.ok) throw new Error("AI demo request failed.");
  return (await response.json()) as AiDemoResult;
}
