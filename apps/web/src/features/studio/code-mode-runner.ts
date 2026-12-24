import type { ComponentDefinition, ICodeModeHost } from "@muejam/sdk";
import { type CodeModePlan, planCodeModeFromPrompt } from "./code-mode-ai";
import { requestRemoteCodeModePlan } from "./code-mode-ai-client";

export interface CodeModeAiResult {
  readonly plan: CodeModePlan;
  readonly components: readonly ComponentDefinition[];
  readonly credits: number;
  readonly source: "ai-api" | "local";
}

function hostContext(host: ICodeModeHost): string {
  const summary = host.timeline.getSummary();
  return `${summary.widthPx}x${summary.heightPx} @ ${summary.fpsNum}/${summary.fpsDen} fps, ${summary.clipCount} clips, duration ${Math.round((summary.durationFlicks / 705_600_000) * 10) / 10}s`;
}

async function executePlanScript(host: ICodeModeHost, plan: CodeModePlan) {
  const [{ createSandboxEngine }, { createCodeModeFirewall, createLocalSandboxPort }] =
    await Promise.all([import("@muejam/sandbox/runtime"), import("@muejam/sandbox/firewall")]);
  const engine = await createSandboxEngine();
  engine.warmup();
  const firewall = createCodeModeFirewall({
    host,
    executor: createLocalSandboxPort(engine),
  });
  const execution = await firewall.execute(plan.script, "propose");
  return {
    components: execution.bundle.components ?? [],
    credits: execution.quote.estimatedCreditsTotal,
  };
}

/** Prompt -> AI API (fallback local planner) -> QuickJS validation -> frozen components + Markdown plan. */
export async function generateCodeModePlan(
  host: ICodeModeHost,
  prompt: string,
): Promise<CodeModeAiResult> {
  const remote = await requestRemoteCodeModePlan(prompt, hostContext(host));
  if (remote !== null) {
    try {
      const executed = await executePlanScript(host, remote);
      if (executed.components.length > 0) {
        return { plan: remote, ...executed, source: "ai-api" };
      }
    } catch {
      // Fall through to the deterministic local planner when the model output is invalid.
    }
  }
  const plan = planCodeModeFromPrompt(prompt);
  const executed = await executePlanScript(host, plan);
  return { plan, ...executed, source: "local" };
}
