import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..");
const LEDGER_PATH = path.join(REPO_ROOT, ".agents", "state", "features.json");
const TASKS_MD_PATH = path.join(REPO_ROOT, "TASKS.md");

const REQUIRED_P0_REQS = [
  "REQ-INT-01",
  "REQ-INT-02",
  "REQ-INT-03",
  "REQ-INT-04",
  "REQ-TIM-01",
  "REQ-TIM-02",
  "REQ-TIM-03",
  "REQ-TIM-04",
  "REQ-TIM-05",
  "REQ-TIM-06",
  "REQ-TIM-07",
  "REQ-MED-01",
  "REQ-MED-02",
  "REQ-MED-03",
  "REQ-MED-04",
  "REQ-MED-05",
  "REQ-MED-06",
  "REQ-MED-07",
  "REQ-AGT-01",
  "REQ-AGT-02",
  "REQ-AGT-03",
  "REQ-AGT-04",
  "REQ-SEM-01",
  "REQ-SEM-02",
  "REQ-EXT-01",
  "REQ-PUB-03",
  "REQ-PERF-01",
  "REQ-PERF-02",
  "REQ-PERF-03",
  "REQ-PERF-04",
  "REQ-PERF-05",
  "REQ-PERF-06",
  "REQ-PERF-07",
  "REQ-PERF-08",
  "REQ-DATA-01",
  "REQ-DATA-02",
  "REQ-DATA-03",
  "REQ-DATA-04",
  "REQ-DATA-05",
  "REQ-SEC-01",
  "REQ-SEC-02",
  "REQ-SEC-03",
  "REQ-SEC-04",
  "REQ-SEC-05",
  "REQ-SEC-06",
  "REQ-SEC-07",
  "REQ-SEC-08",
];

const TRACK_HEADERS = [
  ["core-rust", "Developer A — Core Rust, Text WASM & OPFS Storage (`core-rust`)"],
  ["media-gpu", "Developer B — Media Worker, WebCodecs/WebGPU, AudioWorklet & ASR (`media-gpu`)"],
  ["app-edge", "Developer C — SDK, Code Mode Sandbox, Edge API, DB/Stripe & React UI (`app-edge`)"],
  [
    "frontend-next",
    "Developer D — Next.js Frontend, Cairo Print Design System & Bilingual Workspace (`frontend-next`)",
  ],
];

function validateTaskFields(task, errors) {
  if (task.status !== "FAIL" && task.status !== "PASS") errors.push(`Invalid status on ${task.id}`);
  if (!Array.isArray(task.owned_paths) || task.owned_paths.length === 0) {
    errors.push(`Missing owned_paths on ${task.id}`);
  }
  if (!Array.isArray(task.acceptance) || task.acceptance.length === 0) {
    errors.push(`Missing acceptance on ${task.id}`);
  }
}

function indexTasks(tasks, errors) {
  const byId = new Map();
  for (const t of tasks) {
    if (byId.has(t.id)) errors.push(`Duplicate task id: ${t.id}`);
    byId.set(t.id, t);
    validateTaskFields(t, errors);
  }
  return byId;
}

function visitTask(id, stack, state, byId, errors) {
  const cur = state.get(id) ?? 0;
  if (cur === 1) {
    errors.push(`Dependency cycle: ${[...stack, id].join(" -> ")}`);
    return;
  }
  if (cur === 2) return;
  state.set(id, 1);
  for (const dep of byId.get(id)?.depends_on ?? []) {
    if (!byId.has(dep)) errors.push(`Unknown dependency ${dep} on ${id}`);
    else visitTask(dep, [...stack, id], state, byId, errors);
  }
  state.set(id, 2);
}

function validateLedger(ledger) {
  const errors = [];
  const byId = indexTasks(ledger.tasks, errors);
  const state = new Map();
  for (const t of ledger.tasks) visitTask(t.id, [], state, byId, errors);
  const covered = new Set(ledger.tasks.flatMap((t) => t.req_ids ?? []));
  for (const req of REQUIRED_P0_REQS) {
    if (!covered.has(req)) errors.push(`Uncovered P0 SRS requirement: ${req}`);
  }
  return errors;
}

function taskStateLabel(task, passed) {
  if (task.status === "PASS") return "`PASS`";
  const ready = task.depends_on.every((d) => passed.has(d));
  return ready ? "**READY**" : "WAIT";
}

function formatTrackRow(task, passed) {
  const box = task.status === "PASS" ? "[x]" : "[ ]";
  const state = taskStateLabel(task, passed);
  const deps = task.depends_on.length > 0 ? task.depends_on.join(", ") : "—";
  const reqs = task.req_ids.map((r) => `\`${r}\``).join(" ");
  const paths = task.owned_paths.map((p) => `\`${p}\``).join("<br>");
  return `| ${box} \`${task.id}\` | ${state} | Wk ${task.week} | ${task.title} | ${deps} | ${reqs} | ${paths} |`;
}

function renderTrackSummary(tasks, passed) {
  const lines = [
    "| Developer Track | Scope & Handoff Rule | Total | Ready Now | Passed |",
    "| :--- | :--- | :-: | :-: | :-: |",
  ];
  for (const [key] of TRACK_HEADERS) {
    const group = tasks.filter((t) => t.track === key);
    const passN = group.filter((t) => t.status === "PASS").length;
    const readyN = group.filter(
      (t) => t.status === "FAIL" && t.depends_on.every((d) => passed.has(d)),
    ).length;
    const note =
      key === "app-edge"
        ? "Core UI/API; Dev A/B assist on `T-031`/`T-032`"
        : key === "frontend-next"
          ? "Next.js/Tailwind redesign; owns `apps/web` UI after legacy retirement"
          : `\`${tasks.find((t) => t.track === key)?.track ?? key}\``;
    lines.push(`| **\`${key}\`** | ${note} | ${group.length} | **${readyN}** | ${passN} |`);
  }
  return lines.join("\n");
}

function renderTasksMarkdown(ledger) {
  const passed = new Set(ledger.tasks.filter((t) => t.status === "PASS").map((t) => t.id));
  const out = [
    "# Muejam Studio — Per-Developer Task Board (`TASKS.md`)",
    "",
    "> **AUTO-GENERATED — DO NOT EDIT MANUALLY.** Source of truth is `.agents/state/features.json`. Regenerate via `bun run tasks:sync`.",
    `> Baselines: \`${ledger.srs_baseline}\` · \`${ledger.gtm_baseline}\` · Progress: **${passed.size}/${ledger.tasks.length} PASS**`,
    "",
    renderTrackSummary(ledger.tasks, passed),
    "",
  ];
  for (const [trackKey, heading] of TRACK_HEADERS) {
    out.push(`---`, "", `## ${heading}`, "");
    out.push("| Task | State | Window | Deliverable | Deps | SRS Reqs | Owned Paths |");
    out.push("| :--- | :-: | :-: | :--- | :--- | :--- | :--- |");
    for (const task of ledger.tasks.filter((t) => t.track === trackKey)) {
      out.push(formatTrackRow(task, passed));
    }
    out.push("");
  }
  return `${out.join("\n")}`;
}

function syncMarkdown(checkOnly) {
  const ledger = JSON.parse(readFileSync(LEDGER_PATH, "utf8"));
  const expected = renderTasksMarkdown(ledger);
  if (!checkOnly) {
    writeFileSync(TASKS_MD_PATH, expected, "utf8");
    console.log(
      `Synced TASKS.md (${ledger.tasks.length} tasks across ${TRACK_HEADERS.length} developer tracks).`,
    );
    return;
  }
  const actual = existsSync(TASKS_MD_PATH) ? readFileSync(TASKS_MD_PATH, "utf8") : "";
  if (actual.replace(/\r\n/g, "\n") !== expected.replace(/\r\n/g, "\n")) {
    console.error(
      "ERROR: TASKS.md is out of sync with .agents/state/features.json. Run `bun run tasks:sync`.",
    );
    process.exit(1);
  }
  console.log("OK: TASKS.md matches .agents/state/features.json.");
}

function parseArgs(argv) {
  const trackIdx = argv.indexOf("--track");
  return {
    readyOnly: argv.includes("--ready"),
    validateOnly: argv.includes("--validate"),
    syncMd: argv.includes("--sync-md"),
    checkSync: argv.includes("--check-sync"),
    track: trackIdx >= 0 ? (argv[trackIdx + 1] ?? null) : null,
  };
}

function formatCliTaskLine(t, isReady) {
  const badge = t.status === "PASS" ? "PASS " : isReady ? "READY" : "WAIT ";
  const deps = t.depends_on.length > 0 ? ` [after: ${t.depends_on.join(",")}]` : "";
  return `  [${badge}] ${t.id} (${t.track.padEnd(13)}) Wk ${t.week.padEnd(5)} | ${t.title}${deps}`;
}

function printTasks(ledger, opts) {
  const passed = new Set(ledger.tasks.filter((t) => t.status === "PASS").map((t) => t.id));
  console.log(
    `Muejam Studio Task Board (${passed.size}/${ledger.tasks.length} PASS) — ${ledger.srs_baseline}`,
  );
  const items = ledger.tasks.filter((t) => !opts.track || t.track === opts.track);
  for (const t of items) {
    const isReady = t.status === "FAIL" && t.depends_on.every((d) => passed.has(d));
    if (opts.readyOnly && !isReady) continue;
    console.log(formatCliTaskLine(t, isReady));
  }
}

function main() {
  const ledger = JSON.parse(readFileSync(LEDGER_PATH, "utf8"));
  const opts = parseArgs(process.argv.slice(2));
  const errors = validateLedger(ledger);
  if (errors.length > 0) {
    for (const err of errors) console.error(`[ERROR] ${err}`);
    process.exit(1);
  }
  if (opts.syncMd) return syncMarkdown(false);
  if (opts.checkSync) return syncMarkdown(true);
  if (opts.validateOnly) {
    console.log(
      `OK: ${ledger.tasks.length} tasks validated, 0 cycles, ${REQUIRED_P0_REQS.length}/${REQUIRED_P0_REQS.length} P0 SRS requirements covered.`,
    );
    return;
  }
  printTasks(ledger, opts);
}

main();
