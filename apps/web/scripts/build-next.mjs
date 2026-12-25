#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(HERE, "..");

function resolveBuildId() {
  const configured = process.env.MUEJAM_BUILD_ID?.trim();
  if (configured !== undefined && configured.length > 0) return configured;
  return "muejam-static";
}

function resolveNextCli() {
  try {
    return createRequire(import.meta.url).resolve("next/dist/bin/next");
  } catch {
    const localCli = join(WEB_ROOT, "node_modules", "next", "dist", "bin", "next");
    if (existsSync(localCli)) return localCli;
    throw new Error(
      "Cannot resolve the local Next.js CLI. Install dependencies in apps/web before building.",
    );
  }
}

function runStep(label, command, args, env) {
  console.log(`[build-next] ${label}`);
  const result = spawnSync(command, args, { cwd: WEB_ROOT, env, stdio: "inherit" });
  if (result.error !== undefined) {
    throw new Error(`${label} failed to start: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status ?? "unknown"}.`);
  }
}

function main() {
  const buildId = resolveBuildId();
  const env = {
    ...process.env,
    MUEJAM_BUILD_ID: buildId,
    NEXT_TELEMETRY_DISABLED: process.env.NEXT_TELEMETRY_DISABLED ?? "1",
  };
  const nextCli = resolveNextCli();
  const generateScript = join(HERE, "generate-csp-hashes.mjs");
  console.log(`[build-next] Using MUEJAM_BUILD_ID=${buildId}`);
  runStep("next build (pass 1/2)", process.execPath, [nextCli, "build"], env);
  runStep("generate CSP hashes", process.execPath, [generateScript], env);
  runStep("next build (pass 2/2)", process.execPath, [nextCli, "build"], env);
  runStep("verify CSP hashes", process.execPath, [generateScript, "--verify"], env);
  console.log(`[build-next] Build complete (MUEJAM_BUILD_ID=${buildId}).`);
}

try {
  main();
} catch (error) {
  console.error(`[build-next] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
