import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");

const MAX_BLOB_BYTES = 500 * 1024;
const BLOB_CAP_EXEMPT_RE = /^(bun\.lock|Cargo\.lock|docs\/.*\.html)$/i;
const SOFT_LOC = 400;
const HARD_LOC = 450;
const BANNED_EXT_RE = /\.(wasm|mp4|mov|mkv|onnx|pdf)$/i;
const INLINE_SRC_TEST_RE = /^(apps|packages)\/[^/]+\/src\/.*\.(test|spec)\.(ts|tsx|mjs|js)$/i;
const SOURCE_LOC_RE = /\.(rs|ts|tsx|wgsl|mjs)$/i;
const EXCLUDED_DIRS_RE = /(^|\/)(generated|pkg|dist|drizzle|node_modules|target)\//;
const CONV_COMMIT_RE =
  /^(feat|fix|refactor|test|docs|perf|chore|build|ci)(\([a-z0-9_-]+\))?(!)?:\s.{3,}/;
const SECRET_PATTERNS = [
  /sk_(live|test)_[A-Za-z0-9]{16,}/,
  /whsec_[A-Za-z0-9]{16,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];
const SECRET_WHITELIST = new Set([".env.example", "scripts/git-guard.mjs"]);
const REQUIRED_JSON = [
  ".agents/hooks.json",
  ".agents/state/features.json",
  ".agents/plugins/muejam-mcp/plugin.json",
  ".agents/plugins/muejam-mcp/mcp_config.json",
  "biome.json",
  "package.json",
  "turbo.json",
  "tsconfig.base.json",
];
const REQUIRED_DOCS = [
  "docs/README.md",
  "docs/specs/SRS.md",
  "docs/specs/SRS.html",
  "docs/specs/GTM_AND_ECONOMICS.md",
  "docs/specs/GTM_AND_ECONOMICS.html",
  "docs/ROADMAP.md",
  "docs/GUIDEBOOK.md",
  "docs/NAMING_RULES.md",
  "docs/STYLE_GUIDE.md",
  "docs/ARCHITECTURE.md",
  "docs/design/AI_WEB_DESIGN_HARD_RULES.md",
  "docs/design/AI_WEB_DESIGN_ANTI_PATTERNS.md",
  ".agents/skills/ai-web-design-anti-patterns/SKILL.md",
  "TASKS.md",
  "docs/adr/README.md",
  "docs/adr/0001-flicks-timebase-and-int53-wire.md",
  "docs/adr/0002-webcodecs-webgpu-mediabunny-tiny-rust.md",
  "docs/adr/0003-immutable-snapshots-and-dirty-track-index.md",
  "docs/adr/0004-main-audiocontext-worker-ducking-and-dpb-disposal.md",
  "docs/adr/0005-code-mode-quickjs-ng-and-plpgsql-wallet.md",
  "docs/adr/0006-lazy-text-wasm-and-preencode-rgba-parity.md",
  "docs/adr/0007-two-stage-editorial-verifier.md",
  "docs/adr/0008-dual-html-coop-direct-r2-and-allowlist-egress.md",
];

function getStagedFiles() {
  const out = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return out
    .split(/\r?\n/)
    .map((f) => f.trim().replace(/\\/g, "/"))
    .filter(Boolean);
}

function checkLocLimit(relPath, content, errors, warnings) {
  if (!SOURCE_LOC_RE.test(relPath) || EXCLUDED_DIRS_RE.test(relPath)) return;
  const loc = content.split(/\r?\n/).length;
  if (loc > HARD_LOC) {
    errors.push(`Source file exceeds ${HARD_LOC}-LOC hard cap (${loc} lines): ${relPath}`);
  } else if (loc > SOFT_LOC) {
    warnings.push(`Source file exceeds ${SOFT_LOC}-LOC soft cap (${loc} lines): ${relPath}`);
  }
}

function checkSecrets(relPath, content, errors) {
  if (SECRET_WHITELIST.has(relPath) || EXCLUDED_DIRS_RE.test(relPath)) return;
  const hit = SECRET_PATTERNS.find((pat) => pat.test(content));
  if (hit) errors.push(`Potential secret detected in ${relPath} (matched ${hit})`);
}

function checkFileRules(relPath, errors, warnings) {
  const fullPath = path.join(REPO_ROOT, relPath);
  if (!existsSync(fullPath)) return;
  if (BANNED_EXT_RE.test(relPath)) errors.push(`Blocked binary/media extension: ${relPath}`);
  if (INLINE_SRC_TEST_RE.test(relPath)) {
    errors.push(`Tests must live under dedicated tests/ dir (never inside src/): ${relPath}`);
  }

  const size = statSync(fullPath).size;
  if (size > MAX_BLOB_BYTES && !BLOB_CAP_EXEMPT_RE.test(relPath)) {
    errors.push(`File exceeds 500 KiB cap (${Math.round(size / 1024)} KiB): ${relPath}`);
  }
  const content = readFileSync(fullPath, "utf8");
  checkLocLimit(relPath, content, errors, warnings);
  checkSecrets(relPath, content, errors);
}

function checkLineBudget(relPath, limit, strictLt, errors) {
  const full = path.join(REPO_ROOT, relPath);
  if (!existsSync(full)) return;
  const lines = readFileSync(full, "utf8").split(/\r?\n/).length;
  const over = strictLt ? lines >= limit : lines > limit;
  if (over) errors.push(`${relPath} exceeds ${limit}-line budget (${lines} lines)`);
}

function validateJsonFile(relPath, errors) {
  const full = path.join(REPO_ROOT, relPath);
  if (!existsSync(full)) {
    errors.push(`Missing required config file: ${relPath}`);
    return;
  }
  try {
    JSON.parse(readFileSync(full, "utf8"));
  } catch (err) {
    errors.push(`Invalid JSON in ${relPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function validateGovernanceFiles(errors) {
  checkLineBudget("AGENTS.md", 110, false, errors);
  checkLineBudget("MEMORY.md", 200, true, errors);
  for (const rel of REQUIRED_JSON) validateJsonFile(rel, errors);
  for (const rel of REQUIRED_DOCS) {
    if (!existsSync(path.join(REPO_ROOT, rel))) {
      errors.push(`Missing required governance doc/ADR: ${rel}`);
    }
  }
}

function runCommitMsgCheck(msgFile) {
  const firstLine = readFileSync(msgFile, "utf8").split(/\r?\n/)[0]?.trim() ?? "";
  if (firstLine.startsWith("Merge ") || firstLine.startsWith("Revert ")) return;
  if (!CONV_COMMIT_RE.test(firstLine)) {
    console.error("[git-guard] Commit message must follow Conventional Commits:");
    console.error("  Expected: <type>(<scope>)?: <description> (e.g., feat(kernel): add flicks)");
    console.error(`  Received: "${firstLine}"`);
    process.exit(1);
  }
}

function runStagedCheck() {
  const staged = getStagedFiles();
  const errors = [];
  const warnings = [];

  validateGovernanceFiles(errors);
  for (const rel of staged) checkFileRules(rel, errors, warnings);
  for (const w of warnings) console.warn(`[git-guard WARN] ${w}`);
  if (errors.length > 0) {
    for (const e of errors) console.error(`[git-guard FAIL] ${e}`);
    process.exit(1);
  }

  if (staged.some((f) => f === ".agents/state/features.json" || f === "TASKS.md")) {
    execFileSync("node", ["scripts/tasks.mjs", "--check-sync"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
  }
  if (staged.some((f) => f.endsWith(".rs") || f.endsWith("Cargo.toml"))) {
    execFileSync("cargo", ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });
  }
  const hasTs = staged.some((f) => /\.(ts|tsx|mjs)$/.test(f) && !f.startsWith(".agents/"));
  if (hasTs && existsSync(path.join(REPO_ROOT, "node_modules"))) {
    execFileSync("bun", ["run", "check"], { cwd: REPO_ROOT, stdio: "inherit" });
  }
}

function runSelfTest() {
  const errors = [];
  validateGovernanceFiles(errors);
  if (!CONV_COMMIT_RE.test("feat(kernel): implement flicks i64 math")) {
    errors.push("Self-test failed: valid conventional commit rejected");
  }
  if (CONV_COMMIT_RE.test("updated stuff")) {
    errors.push("Self-test failed: invalid commit message accepted");
  }
  if (!SECRET_PATTERNS[0].test(`${"sk_live_"}${"1234567890abcdef"}`)) {
    errors.push("Self-test failed: synthetic secret pattern not detected");
  }
  if (SOURCE_LOC_RE.test(".agents/state/features.json")) {
    errors.push("Self-test failed: features.json matched source LOC regex");
  }
  if (
    !INLINE_SRC_TEST_RE.test("packages/media-engine/src/capabilities/probes.test.ts") ||
    INLINE_SRC_TEST_RE.test("packages/media-engine/tests/capabilities/probes.test.ts")
  ) {
    errors.push("Self-test failed: inline-src test check invalid");
  }
  if (errors.length > 0) {
    for (const e of errors) console.error(`[git-guard SELF-TEST FAIL] ${e}`);
    process.exit(1);
  }
  console.log(
    "OK: git-guard self-test passed (governance files, ADRs 01-08, JSON configs, commit regex, secrets, LOC).",
  );
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--self-test")) return runSelfTest();
  if (args.includes("--staged")) return runStagedCheck();
  if (args[0] === "--commit-msg" && args[1]) return runCommitMsgCheck(args[1]);
  console.error("Usage: node scripts/git-guard.mjs [--self-test | --staged | --commit-msg <file>]");
  process.exit(1);
}

main();
