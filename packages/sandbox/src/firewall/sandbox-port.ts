import type {
  SandboxEngine,
  SandboxExecutionResult,
  SandboxReadSnapshot,
  SandboxWorkerClient,
} from "../runtime";
import { FirewallError } from "./errors";

export interface CodeModeSandboxRequest {
  readonly code: string;
  readonly snapshot: SandboxReadSnapshot;
}

export interface CodeModeSandboxPort {
  execute(request: CodeModeSandboxRequest): Promise<SandboxExecutionResult>;
}

/** Adapts a local T-021 QuickJS SandboxEngine to the Code Mode firewall port. */
export function createLocalSandboxPort(engine: SandboxEngine): CodeModeSandboxPort {
  if (engine === null || typeof engine !== "object" || typeof engine.execute !== "function") {
    throw new FirewallError("invalid_request", "Local sandbox adapter requires a SandboxEngine.");
  }
  return {
    execute: async (request) =>
      engine.execute({
        code: request.code,
        snapshot: request.snapshot,
        baseRev: request.snapshot.timeline.summary.revision,
      }),
  };
}

/** Adapts a T-021 SandboxWorkerClient to the Code Mode firewall port. */
export function createWorkerSandboxPort(client: SandboxWorkerClient): CodeModeSandboxPort {
  if (client === null || typeof client !== "object" || typeof client.execute !== "function") {
    throw new FirewallError(
      "invalid_request",
      "Worker sandbox adapter requires a SandboxWorkerClient.",
    );
  }
  return {
    execute: async (request) => {
      const result = await client.execute({ code: request.code, snapshot: request.snapshot });
      return { bundle: result.bundle, metrics: result.metrics };
    },
  };
}
