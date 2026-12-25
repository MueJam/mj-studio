import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createNetServer } from "node:net";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";

export const WEB_ROOT = resolve(import.meta.dirname, "../..");
export const REPO_ROOT = resolve(WEB_ROOT, "../..");

export interface CspViolation {
  readonly violatedDirective: string;
  readonly blockedURI: string;
}

export const stubState = {
  requests: [] as Array<{ url: string; headers: Record<string, string | string[] | undefined> }>,
};

export function readText(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), "utf8");
}

export function existsRepo(relPath: string): boolean {
  return existsSync(resolve(REPO_ROOT, relPath));
}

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

export async function freePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createNetServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

function killChild(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

async function waitReady(
  origin: string,
  path: string,
  child: ChildProcess,
  logs: string[],
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Server exited early (${child.exitCode}).\n${logs.join("").slice(-3_000)}`);
    }
    try {
      const res = await fetch(`${origin}${path}`, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // keep polling until deadline
    }
    await new Promise((done) => setTimeout(done, 350));
  }
  throw new Error(
    `Server did not become ready at ${origin}${path}.\n${logs.join("").slice(-3_000)}`,
  );
}

export interface RunningServer {
  readonly origin: string;
  readonly logs: string[];
  close(): Promise<void>;
}

async function startNext(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  path: string,
  timeoutMs: number,
) {
  const port = await freePort();
  const logs: string[] = [];
  const child = spawn("bun", ["x", "next", ...args, "-p", String(port), "-H", "127.0.0.1"], {
    cwd: WEB_ROOT,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env },
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  const origin = `http://127.0.0.1:${port}`;
  await waitReady(origin, path, child, logs, timeoutMs);
  return {
    origin,
    logs,
    async close() {
      killChild(child);
      await new Promise((done) => setTimeout(done, 250));
    },
  } satisfies RunningServer;
}

export function startNextProduction(env: NodeJS.ProcessEnv = {}): Promise<RunningServer> {
  return startNext(["start"], env, "/en", 30_000);
}

export function startNextDev(env: NodeJS.ProcessEnv): Promise<RunningServer> {
  return startNext(["dev"], env, "/en", 120_000);
}

export async function startWorkerPreview(
  options: { readonly vars?: Readonly<Record<string, string>> } = {},
): Promise<RunningServer> {
  const port = await freePort();
  const logs: string[] = [];
  const varArgs = Object.entries(options.vars ?? {}).flatMap(([key, value]) => [
    "--var",
    `${key}:${value}`,
  ]);
  const child = spawn(
    "bun",
    [
      "x",
      "opennextjs-cloudflare",
      "preview",
      "--",
      "--port",
      String(port),
      "--ip",
      "127.0.0.1",
      ...varArgs,
    ],
    {
      cwd: WEB_ROOT,
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", WRANGLER_SEND_METRICS: "false" },
      shell: process.platform === "win32",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  const origin = `http://127.0.0.1:${port}`;
  await waitReady(origin, "/en", child, logs, 90_000);
  return {
    origin,
    logs,
    async close() {
      killChild(child);
      await new Promise((done) => setTimeout(done, 400));
    },
  } satisfies RunningServer;
}

export interface StubEdgeServer {
  readonly origin: string;
  close(): Promise<void>;
}

export async function startStubEdgeServer(): Promise<StubEdgeServer> {
  stubState.requests = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    stubState.requests.push({ url: req.url ?? "", headers: req.headers });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url?.startsWith("/api/echo")) {
      send(200, { ok: true, path: req.url, cookie: req.headers.cookie ?? null });
      return;
    }
    if (req.url?.startsWith("/api/auth/me")) {
      const cookie = req.headers.cookie ?? "";
      if (!cookie.includes("session=test")) {
        send(401, { error: { code: "unauthorized" } });
        return;
      }
      send(200, {
        user: {
          id: "11111111-1111-4111-8111-111111111111",
          email: "viewer@example.com",
          displayName: "RSC Viewer",
          avatarUrl: null,
          mfaEnabled: false,
        },
      });
      return;
    }
    send(404, { error: { code: "not_found" } });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

export async function launchBrowser(): Promise<Browser> {
  try {
    if (existsSync(chromium.executablePath())) {
      return await chromium.launch({ headless: true });
    }
  } catch {
    // fall through to system Chrome
  }
  return await chromium.launch({ channel: "chrome", headless: true });
}

export function trackPage(page: Page): { errors: string[] } {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return { errors };
}

export async function installViolationCollector(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const target = window as Window & { __cspViolations?: CspViolation[] };
    target.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      target.__cspViolations?.push({
        violatedDirective: event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });
}

export async function readViolations(page: Page): Promise<CspViolation[]> {
  return await page.evaluate(
    () => (window as Window & { __cspViolations?: CspViolation[] }).__cspViolations ?? [],
  );
}

export function nonceFromCsp(csp: string): string {
  return /'nonce-([A-Za-z0-9+/=_-]+)'/.exec(csp)?.[1] ?? "";
}
