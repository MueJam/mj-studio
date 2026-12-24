import type { ComponentDefinition, ICodeModeHost } from "@muejam/sdk";
import { requestAiCodeModePlan } from "./code-mode-ai-client";
import type { CodeModePlan } from "./code-mode-types";

export interface CodeModeAiResult {
  readonly plan: CodeModePlan;
  readonly components: readonly ComponentDefinition[];
  readonly credits: number;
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

/** Prompt -> real AI API plan -> QuickJS sandbox validation -> frozen components + Markdown plan. */
export async function generateCodeModePlan(
  host: ICodeModeHost,
  prompt: string,
): Promise<CodeModeAiResult> {
  const plan = await requestAiCodeModePlan(prompt, hostContext(host));
  const executed = await executePlanScript(host, plan);
  if (executed.components.length === 0) {
    throw new Error("The AI plan did not contain any buildable components.");
  }
  return { plan, ...executed };
}
