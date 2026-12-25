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
const SENSITIVE_KEY_PATTERN =
  /(?:SECRET|TOKEN|PASSWORD|PASSWD|API_KEY|ACCESS_KEY|PRIVATE_KEY|HMAC|CREDENTIAL|ENCRYPTION|SIGNING|DATABASE_URL|DSN)/i;
const COMMON_PLACEHOLDER_VALUES = new Set([
  "secret",
  "password",
  "passwd",
  "changeme",
  "example",
  "dummy",
  "placeholder",
  "default",
  "local",
  "test",
  "none",
  "null",
  "undefined",
  "admin",
  "root",
  "user",
  "true",
  "false",
]);
const DOUBLE_QUOTE_ESCAPES = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\", $: "$" };

function toPosixPath(value) {
  return value.split(sep).join("/");
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSensitiveKey(key) {
  return SENSITIVE_KEY_PATTERN.test(key);
}

function unescapeDoubleQuoted(value) {
  return value.replace(/\\([nrt"\\$])/g, (_, char) => DOUBLE_QUOTE_ESCAPES[char] ?? char);
}

function stripInlineComment(value) {
  return value.replace(/\s+#.*$/u, "").trim();
}

function isEscapedQuote(value, index) {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && value[cursor] === "\\"; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findClosingQuote(value, quote) {
  for (let index = 1; index < value.length; index += 1) {
    if (value[index] === quote && !isEscapedQuote(value, index)) return index;
  }
  return -1;
}

function parseEnvValue(raw) {
  const trimmed = raw.trim();
  const quote = trimmed[0];
  if (quote !== '"' && quote !== "'") return stripInlineComment(trimmed);
  const end = findClosingQuote(trimmed, quote);
  if (end < 0) return stripInlineComment(trimmed);
  const inner = trimmed.slice(1, end);
  return quote === '"' ? unescapeDoubleQuoted(inner) : inner;
}

function parseEnvLine(rawLine) {
  let line = rawLine.trim();
  if (line.length === 0 || line.startsWith("#")) return null;
  if (/^export\s+/i.test(line)) line = line.replace(/^export\s+/i, "");
  const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
  const key = match?.[1];
  if (key === undefined) return null;
  const value = parseEnvValue(match?.[2] ?? "");
  return value.length > 0 ? [key, value] : null;
}

export function parseEnvEntries(source) {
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

function collectPublicValues(localEntries) {
  const values = new Set();
  for (const [key, value] of localEntries) {
    if (key.startsWith(PUBLIC_ENV_PREFIX)) values.add(value);
  }
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string" && key.startsWith(PUBLIC_ENV_PREFIX)) values.add(value);
  }
  return values;
}

function collectProcessSecrets() {
  const entries = [];
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value !== "string" || value.length === 0) continue;
    if (key.startsWith(PUBLIC_ENV_PREFIX) || !isSensitiveKey(key)) continue;
    entries.push([key, value]);
  }
  return entries;
}

function isSecretCandidate(key, value, publicValues) {
  if (key.startsWith(PUBLIC_ENV_PREFIX) || publicValues.has(value)) return false;
  const minimumLength = isSensitiveKey(key) ? 3 : 8;
  if (value.length < minimumLength) return false;
  return !(value.length < 8 && COMMON_PLACEHOLDER_VALUES.has(value.toLowerCase()));
}

export function collectLocalSecrets(webRoot) {
  const localEntries = collectLocalEnvEntries(webRoot);
  const publicValues = collectPublicValues(localEntries);
  const secrets = new Map();
  for (const [key, value] of [...localEntries, ...collectProcessSecrets()]) {
    if (isSecretCandidate(key, value, publicValues)) secrets.set(key, value);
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
