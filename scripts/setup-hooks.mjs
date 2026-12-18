import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");

function main() {
  if (!existsSync(path.join(REPO_ROOT, ".git"))) {
    process.stdout.write(
      "[setup-hooks] No .git directory detected (CI/export) — skipping hook config.\n",
    );
    return;
  }

  execFileSync("git", ["config", "core.hooksPath", ".githooks"], {
    cwd: REPO_ROOT,
    stdio: "inherit",
  });
  process.stdout.write("[setup-hooks] Configured git core.hooksPath -> .githooks\n");
}

main();
