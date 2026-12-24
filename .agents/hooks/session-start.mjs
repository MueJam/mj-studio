import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");

function readGitBranch() {
  try {
    return (
      execFileSync("git", ["branch", "--show-current"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || "detached"
    );
  } catch {
    return "uninitialized";
  }
}

function summarizeTasks() {
  const ledgerPath = path.join(REPO_ROOT, ".agents", "state", "features.json");
  const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
  const tracks = { "core-rust": 0, "media-gpu": 0, "app-edge": 0, "frontend-next": 0 };
  let passCount = 0;

  for (const task of ledger.tasks) {
    if (task.status === "PASS") {
      passCount += 1;
    } else if (task.track in tracks) {
      tracks[task.track] += 1;
    }
  }

  return { total: ledger.tasks.length, passCount, tracks };
}

function latestProgressHeading() {
  try {
    const progressPath = path.join(REPO_ROOT, "docs", "PROGRESS.md");
    const lines = readFileSync(progressPath, "utf8").split(/\r?\n/);
    const headings = lines.filter((line) => line.startsWith("## "));
    return headings.at(-1)?.replace(/^##\s+/, "") ?? "None";
  } catch {
    return "None";
  }
}

function main() {
  // Drain stdin cleanly per Antigravity hook contract.
  try {
    readFileSync(0, "utf8");
  } catch {
    // Ignore empty stdin during local dry runs.
  }

  try {
    const branch = readGitBranch();
    const { total, passCount, tracks } = summarizeTasks();
    const lastSession = latestProgressHeading();
    const brief = [
      `[Muejam Shift-Change Brief] Branch: ${branch} | Task Progress: ${passCount}/${total} PASS.`,
      `Remaining FAIL by track — core-rust: ${tracks["core-rust"]}, media-gpu: ${tracks["media-gpu"]}, app-edge: ${tracks["app-edge"]}, frontend-next: ${tracks["frontend-next"]}.`,
      `Latest handoff: ${lastSession}.`,
      "Protocol: Read MEMORY.md + docs/PROGRESS.md, run `bun run tasks --ready`, follow TDD + Power of 10, and never flip PASS without fresh-context-verifier.",
    ].join("\n");

    const output = {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: brief,
          },
        },
      ],
    };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (err) {
    process.stderr.write(`[session-start] ${err instanceof Error ? err.message : String(err)}\n`);
    process.stdout.write("{}\n");
  }
}

main();
