import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateWorkerFreshness } from "./next-foundation-helpers";

const GUARD_MODULE = "../../scripts/opennext-env-guard.mjs";

async function loadGuard(): Promise<{
  parseEnvEntries: (source: string) => Array<[string, string]>;
  collectLocalSecrets: (webRoot: string) => Array<[string, string]>;
  sanitizeCloudflareNextEnv: (openNextDir: string) => number;
  assertNoEmbeddedSecrets: (openNextDir: string, webRoot: string) => void;
}> {
  return (await import(GUARD_MODULE)) as Awaited<ReturnType<typeof loadGuard>>;
}

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "muejam-opennext-guard-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.MUEJAM_TEST_SECRET;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("T-056 OpenNext env guard", () => {
  it("parses export prefixes, escaped double quotes, single quotes and inline comments", async () => {
    const guard = await loadGuard();
    const parsed = guard.parseEnvEntries(`# comment
export DATABASE_URL="postgres://user:pass@db.example/muejam?sslmode=require"
PAYMOB_HMAC_SECRET="line1\\nline2-secret" # trailing comment
SINGLE_QUOTED='value # kept' # trailing
INLINE_SECRET=inline-secret # comment
SHORT_TOKEN=xyz
NEXT_PUBLIC_NAME=public
ESCAPED_BACKSLASH="abc\\\\"
SINGLE_ESCAPED='end\\''
`);
    expect(parsed).toEqual([
      ["DATABASE_URL", "postgres://user:pass@db.example/muejam?sslmode=require"],
      ["PAYMOB_HMAC_SECRET", "line1\nline2-secret"],
      ["SINGLE_QUOTED", "value # kept"],
      ["INLINE_SECRET", "inline-secret"],
      ["SHORT_TOKEN", "xyz"],
      ["NEXT_PUBLIC_NAME", "public"],
      ["ESCAPED_BACKSLASH", "abc\\"],
      ["SINGLE_ESCAPED", "end\\'"],
    ]);
  });

  it("strips all non-public keys from next-env.mjs and stays idempotent", async () => {
    const guard = await loadGuard();
    const openNext = join(makeTempDir(), ".open-next");
    mkdirSync(join(openNext, "cloudflare"), { recursive: true });
    const envPath = join(openNext, "cloudflare", "next-env.mjs");
    writeFileSync(
      envPath,
      `export const production = ${JSON.stringify({
        NEXT_PUBLIC_OK: "public",
        DATABASE_URL: "postgres://user:pass@db.example/muejam",
        SHORT_TOKEN: "xyz",
      })};\nexport const development = {};\nexport const test = {};\n`,
    );
    expect(guard.sanitizeCloudflareNextEnv(openNext)).toBe(2);
    const sanitized = readFileSync(envPath, "utf8");
    expect(sanitized).toContain('"NEXT_PUBLIC_OK":"public"');
    expect(sanitized).not.toContain("DATABASE_URL");
    expect(sanitized).not.toContain("SHORT_TOKEN");
    expect(sanitized).not.toContain("postgres://");
    expect(guard.sanitizeCloudflareNextEnv(openNext)).toBe(0);
  });

  it("detects escaped, commented, short and CI-injected secrets in any text cache file", async () => {
    const guard = await loadGuard();
    const root = makeTempDir();
    const webRoot = join(root, "apps", "web");
    const openNext = join(webRoot, ".open-next");
    const cacheDir = join(openNext, "cache", "muejam-static");
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(
      join(root, ".env.local"),
      `export DATABASE_URL="postgres://user:pass@db.example/muejam"
PAYMOB_HMAC_SECRET="line1\\nline2-secret" # trailing
SHORT_TOKEN=xyz
COMMENTED_SECRET=commented-secret # comment
NEXT_PUBLIC_PUBLIC_VALUE=public-value
`,
    );
    const leakPath = join(cacheDir, "leak.cache");
    const keys = guard.collectLocalSecrets(webRoot).map(([key]) => key);
    for (const expected of [
      "COMMENTED_SECRET",
      "DATABASE_URL",
      "PAYMOB_HMAC_SECRET",
      "SHORT_TOKEN",
    ]) {
      expect(keys).toContain(expected);
    }

    for (const value of [
      "line1\nline2-secret",
      "commented-secret",
      "xyz",
      "postgres://user:pass@db.example/muejam",
    ]) {
      writeFileSync(leakPath, `{"html":"prefix ${value} suffix"}`, "utf8");
      expect(() => guard.assertNoEmbeddedSecrets(openNext, webRoot)).toThrow(
        /embedded local secret/,
      );
    }

    process.env.MUEJAM_TEST_SECRET = "ci-injected-token-123";
    writeFileSync(leakPath, "ci-injected-token-123", "utf8");
    expect(() => guard.assertNoEmbeddedSecrets(openNext, webRoot)).toThrow(/MUEJAM_TEST_SECRET/);

    writeFileSync(leakPath, "public-value", "utf8");
    expect(() => guard.assertNoEmbeddedSecrets(openNext, webRoot)).not.toThrow();
  });
});

describe("T-056 Worker build freshness gate", () => {
  const fresh = {
    manifestBuildId: "muejam-static",
    nextBuildId: "muejam-static",
    expectedBuildId: "muejam-static",
    stampBuildId: "muejam-static",
    stampMtimeMs: 1_000,
    inputMtimeMs: 900,
  };

  it("rejects every stale build-id or timestamp mismatch", () => {
    expect(evaluateWorkerFreshness(fresh)).toBe(true);
    expect(evaluateWorkerFreshness({ ...fresh, manifestBuildId: "other" })).toBe(false);
    expect(evaluateWorkerFreshness({ ...fresh, nextBuildId: "" })).toBe(false);
    expect(evaluateWorkerFreshness({ ...fresh, expectedBuildId: "other" })).toBe(false);
    expect(evaluateWorkerFreshness({ ...fresh, stampBuildId: "other" })).toBe(false);
    expect(evaluateWorkerFreshness({ ...fresh, stampMtimeMs: 800 })).toBe(false);
  });
});
