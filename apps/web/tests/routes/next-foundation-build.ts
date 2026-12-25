import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";

export const WEB_ROOT = resolve(import.meta.dirname, "../..");
export const REPO_ROOT = resolve(WEB_ROOT, "../..");

function run(command: string, args: readonly string[], env?: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, [...args], {
    cwd: WEB_ROOT,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env },
    encoding: "utf8",
    timeout: 420_000,
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").slice(-4_000);
    throw new Error(`${command} ${args.join(" ")} failed (${result.status}).\n${detail}`);
  }
}

const WORKER_BUILD_INPUT_FILES = [
  "next.config.ts",
  "open-next.config.ts",
  "wrangler.toml",
  "package.json",
  "postcss.config.mjs",
  "tsconfig.json",
  "tsconfig.node.json",
  ".env",
  ".env.local",
  ".env.production",
  ".env.production.local",
  ".env.development",
  ".env.development.local",
  "../../.env",
  "../../.env.local",
  "../../.env.production",
  "../../.env.production.local",
  "../../.env.development",
  "../../.env.development.local",
  "../../bun.lock",
  "../../package.json",
  "../../bunfig.toml",
];
const WORKER_BUILD_INPUT_DIRS = ["src", "public", "scripts"];

function newestMtimeMs(target: string): number {
  if (!existsSync(target)) return 0;
  const stats = statSync(target);
  if (stats.isFile()) return stats.mtimeMs;
  let newest = stats.mtimeMs;
  for (const entry of readdirSync(target)) {
    newest = Math.max(newest, newestMtimeMs(resolve(target, entry)));
  }
  return newest;
}

export function workerBuildInputMtimeMs(): number {
  let newest = 0;
  for (const rel of WORKER_BUILD_INPUT_FILES) {
    newest = Math.max(newest, newestMtimeMs(resolve(WEB_ROOT, rel)));
  }
  for (const rel of WORKER_BUILD_INPUT_DIRS) {
    newest = Math.max(newest, newestMtimeMs(resolve(WEB_ROOT, rel)));
  }
  return newest;
}

export interface WorkerFreshnessInput {
  readonly manifestBuildId: string;
  readonly nextBuildId: string;
  readonly expectedBuildId: string;
  readonly stampBuildId: string;
  readonly stampMtimeMs: number;
  readonly inputMtimeMs: number;
}

export function evaluateWorkerFreshness(input: WorkerFreshnessInput): boolean {
  if (input.nextBuildId.length === 0 || input.manifestBuildId !== input.nextBuildId) return false;
  if (input.nextBuildId !== input.expectedBuildId) return false;
  if (input.stampBuildId !== input.nextBuildId) return false;
  // OpenNext preserves template mtimes on worker.js; the stamp is written only after verify passes.
  return input.stampMtimeMs >= input.inputMtimeMs;
}

export function isWorkerBuildFresh(): boolean {
  const nextBuild = resolve(WEB_ROOT, ".next/BUILD_ID");
  const worker = resolve(WEB_ROOT, ".open-next/worker.js");
  const manifestPath = resolve(WEB_ROOT, "src/lib/security/csp-hashes.generated.json");
  const stampPath = resolve(WEB_ROOT, ".open-next/.muejam-build-stamp.json");
  if (
    !existsSync(nextBuild) ||
    !existsSync(worker) ||
    !existsSync(manifestPath) ||
    !existsSync(stampPath)
  ) {
    return false;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { buildId?: string };
  let stampBuildId = "";
  try {
    const stamp = JSON.parse(readFileSync(stampPath, "utf8")) as { buildId?: unknown };
    if (typeof stamp.buildId === "string") stampBuildId = stamp.buildId;
  } catch {
    return false;
  }
  return evaluateWorkerFreshness({
    manifestBuildId: manifest.buildId ?? "",
    nextBuildId: readFileSync(nextBuild, "utf8").trim(),
    expectedBuildId: process.env.MUEJAM_BUILD_ID?.trim() || "muejam-static",
    stampBuildId,
    stampMtimeMs: statSync(stampPath).mtimeMs,
    inputMtimeMs: workerBuildInputMtimeMs(),
  });
}

const BUILD_LOCK_STALE_MS = 10 * 60 * 1000;

function sleep(ms: number): Promise<void> {
  return new Promise((done) => setTimeout(done, ms));
}

function tryAcquireLock(lockDir: string): boolean {
  try {
    mkdirSync(lockDir);
    writeFileSync(resolve(lockDir, "owner"), String(process.pid), "utf8");
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

function clearStaleLock(lockDir: string): void {
  if (!existsSync(lockDir)) return;
  if (Date.now() - statSync(lockDir).mtimeMs > BUILD_LOCK_STALE_MS) {
    rmSync(lockDir, { recursive: true, force: true });
  }
}

async function acquireBuildLock(): Promise<() => void> {
  const lockDir = resolve(WEB_ROOT, ".next-build.lock");
  const deadline = Date.now() + 420_000;
  for (;;) {
    if (tryAcquireLock(lockDir)) {
      return () => rmSync(lockDir, { recursive: true, force: true });
    }
    clearStaleLock(lockDir);
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${lockDir} before building the Worker.`);
    }
    await sleep(250);
  }
}

export async function ensureWorkerBuild(): Promise<void> {
  if (isWorkerBuildFresh()) return;
  const release = await acquireBuildLock();
  try {
    if (isWorkerBuildFresh()) return;
    run("bun", ["run", "build:worker"]);
  } finally {
    release();
  }
}
