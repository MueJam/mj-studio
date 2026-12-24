import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, createServer, preview } from "vite";

export interface TestPreviewServer {
  readonly origin: string;
  readonly outDir: string;
  close(): Promise<void>;
}

const WEB_ROOT = resolve(import.meta.dirname, "../..");
const CONFIG_FILE = resolve(WEB_ROOT, "vite.config.ts");

export async function startTestPreviewServer(): Promise<TestPreviewServer> {
  const outDir = await mkdtemp(join(tmpdir(), "muejam-web-t029-"));
  const closeServer = async (server?: { httpServer: { close(callback: () => void): void } }) => {
    if (server !== undefined) {
      await new Promise<void>((done) => server.httpServer.close(() => done()));
    }
  };
  try {
    // Vitest sets NODE_ENV=test, which makes plugin-react emit jsxDEV debug strings.
    // Build the preview fixture in true production mode so size budgets match `vite build`.
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await build({
        root: WEB_ROOT,
        configFile: CONFIG_FILE,
        mode: "production",
        logLevel: "silent",
        build: { outDir, emptyOutDir: true },
      });
    } finally {
      if (prevNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = prevNodeEnv;
      }
    }
    const server = await preview({
      root: WEB_ROOT,
      configFile: CONFIG_FILE,
      logLevel: "silent",
      build: { outDir, emptyOutDir: true },
      preview: { host: "127.0.0.1", port: 0, strictPort: false },
    });
    const origin = server.resolvedUrls?.local[0]?.replace(/\/+$/, "");
    if (origin === undefined || origin.length === 0) {
      await closeServer(server);
      throw new Error("Vite preview server did not expose a local URL.");
    }
    return {
      origin,
      outDir,
      async close() {
        await closeServer(server);
        await rm(outDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await rm(outDir, { recursive: true, force: true });
    throw error;
  }
}

export interface TestDevServer {
  readonly origin: string;
  close(): Promise<void>;
}

export async function startTestDevServer(): Promise<TestDevServer> {
  const server = await createServer({
    root: WEB_ROOT,
    configFile: CONFIG_FILE,
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0, strictPort: false },
  });
  await server.listen();
  const origin = server.resolvedUrls?.local[0]?.replace(/\/+$/, "");
  if (origin === undefined || origin.length === 0) {
    await server.close();
    throw new Error("Vite dev server did not expose a local URL.");
  }
  return {
    origin,
    async close() {
      await server.close();
    },
  };
}
