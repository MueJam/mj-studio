import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { listFilesRecursive } from "./generate-csp-hashes.mjs";

const PUBLIC_ENV_PREFIX = "NEXT_PUBLIC_";
const ENV_FILE_NAMES = [
  ".env",
  ".env.production",
  ".env.production.local",
  ".env.local",
  ".env.development",
  ".env.development.local",
];

function toPosixPath(value) {
  return value.split(sep).join("/");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isQuotedValue(value) {
  const doubleQuoted = value.startsWith('"') && value.endsWith('"');
  const singleQuoted = value.startsWith("'") && value.endsWith("'");
  return doubleQuoted || singleQuoted;
}

function parseEnvLine(rawLine) {
  const line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) return null;
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
  const key = match?.[1];
  if (key === undefined) return null;
  const rawValue = (match?.[2] ?? "").trim();
  const value = isQuotedValue(rawValue) ? rawValue.slice(1, -1) : rawValue;
  return value.length > 0 ? [key, value] : null;
}

function parseEnvEntries(source) {
  return source
    .split(/\r?\n/)
    .map(parseEnvLine)
    .filter((entry) => entry !== null);
}

function collectEnvEntriesFromFile(filePath, entries) {
  if (!existsSync(filePath)) return;
  entries.push(...parseEnvEntries(readFileSync(filePath, "utf8")));
}

function collectLocalEnvEntries(webRoot) {
  const repoRoot = resolve(webRoot, "..", "..");
  const entries = [];
  for (const directory of [repoRoot, webRoot]) {
    for (const fileName of ENV_FILE_NAMES) {
      collectEnvEntriesFromFile(join(directory, fileName), entries);
    }
  }
  return entries;
}

function collectLocalSecrets(webRoot) {
  const entries = collectLocalEnvEntries(webRoot);
  const publicValues = new Set(
    entries.filter(([key]) => key.startsWith(PUBLIC_ENV_PREFIX)).map(([, value]) => value),
  );
  const secrets = new Map();
  for (const [key, value] of entries) {
    if (key.startsWith(PUBLIC_ENV_PREFIX) || value.length < 8) continue;
    // A non-public key may legitimately reuse a NEXT_PUBLIC_* value (e.g. HASURA_GRAPHQL_URL).
    if (publicValues.has(value)) continue;
    secrets.set(key, value);
  }
  return [...secrets.entries()];
}

function sanitizeEnvLine(line) {
  const match = /^export const (production|development|test) = (\{.*\});\s*$/.exec(line);
  if (match === null) {
    if (line.trim().length === 0) return { line, removed: 0 };
    throw new Error(`Unexpected line in .open-next/cloudflare/next-env.mjs: ${line.slice(0, 80)}`);
  }
  const parsed = JSON.parse(match[2]);
  if (!isRecord(parsed)) throw new Error("Invalid next-env.mjs env object.");
  const kept = {};
  let removed = 0;
  for (const [key, value] of Object.entries(parsed)) {
    if (key.startsWith(PUBLIC_ENV_PREFIX)) kept[key] = value;
    else removed += 1;
  }
  return { line: `export const ${match[1]} = ${JSON.stringify(kept)};`, removed };
}

/**
 * OpenNext embeds every `.env*` value it can find (including monorepo-root `.env.local`)
 * into `.open-next/cloudflare/next-env.mjs`. In production those values belong in Cloudflare
 * Worker variables/secrets, never inside the uploaded bundle. Keep only NEXT_PUBLIC_* values
 * in the generated env module, then verify no local non-public value survives anywhere in
 * the OpenNext output.
 */
export function sanitizeCloudflareNextEnv(openNextDir) {
  const envModulePath = join(openNextDir, "cloudflare", "next-env.mjs");
  if (!existsSync(envModulePath)) return 0;
  const lines = readFileSync(envModulePath, "utf8").split(/\r?\n/);
  const results = lines.map(sanitizeEnvLine);
  const sanitized = results
    .map((result) => result.line)
    .join("\n")
    .replace(/\n+$/u, "");
  const removed = results.reduce((total, result) => total + result.removed, 0);
  writeFileSync(envModulePath, `${sanitized}\n`, "utf8");
  return removed;
}

export function assertNoEmbeddedSecrets(openNextDir, webRoot) {
  const secrets = collectLocalSecrets(webRoot);
  if (secrets.length === 0) return;
  const binaryExtension =
    /\.(?:wasm|bin|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|mp4|webm|mov|pdf|zip|gz|br|node)$/i;
  const files = listFilesRecursive(openNextDir, (filePath) => !binaryExtension.test(filePath));
  const leaks = [];
  for (const filePath of files) {
    const content = readFileSync(filePath, "utf8");
    for (const [key, value] of secrets) {
      if (content.includes(value)) {
        leaks.push(`${key} in ${toPosixPath(relative(openNextDir, filePath))}`);
        break;
      }
    }
  }
  if (leaks.length > 0) {
    throw new Error(
      `OpenNext output contains embedded local secret value(s): ${leaks.slice(0, 8).join("; ")}. Configure Worker secrets/vars instead of bundling .env files.`,
    );
  }
}
