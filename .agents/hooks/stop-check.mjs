import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const SOURCE_RE = /\.(rs|ts|tsx|wgsl|mjs|js|sql)$/;

function getChangedFiles() {
  try {
    const out = execFileSync("git", ["status", "--porcelain"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => line.slice(3).trim());
  } catch {
    return [];
  }
}

function main() {
  let raw = "";
  try {
    raw = readFileSync(0, "utf8");
  } catch {
    process.stdout.write("{}\n");
    return;
  }

  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    // Never loop if continuation is already active or turn did not end normally.
    if (payload.continuationActive === true || payload.terminationReason !== "NO_TOOL_CALL") {
      process.stdout.write("{}\n");
      return;
    }

    const changed = getChangedFiles();
    // Stay completely silent on pure Q&A turns with no modified files.
    if (changed.length === 0) {
      process.stdout.write("{}\n");
      return;
    }

    const touchedSource = changed.some((f) => SOURCE_RE.test(f) && !f.startsWith(".agents/"));
    const touchedProgress = changed.some((f) => f === "docs/PROGRESS.md");

    if (touchedSource && !touchedProgress) {
      process.stderr.write(
        "[stop-check] Reminder: source files changed without updating docs/PROGRESS.md (non-blocking).\n",
      );
    }

    process.stdout.write("{}\n");
  } catch (err) {
    process.stderr.write(`[stop-check] ${err instanceof Error ? err.message : String(err)}\n`);
    process.stdout.write("{}\n");
  }
}

main();
