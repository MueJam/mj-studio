import { readFileSync } from "node:fs";

const MAX_TOKENS = 2048;

function consumeQuoted(input, startIdx, quoteChar) {
  let out = "";
  let i = startIdx + 1;
  while (i < input.length) {
    const ch = input[i];
    if (ch === "\\" && quoteChar !== "'" && i + 1 < input.length) {
      out += input[i + 1];
      i += 2;
      continue;
    }
    if (ch === quoteChar) return { text: out, nextIdx: i + 1 };
    out += ch;
    i += 1;
  }
  return { text: out, nextIdx: i };
}

function readOperatorLength(input, idx) {
  const ch = input[idx];
  const next = input[idx + 1] ?? "";
  if ((ch === "&" && next === "&") || (ch === "|" && next === "|")) return 2;
  if (ch === ";" || ch === "|" || ch === "\n") return 1;
  return 0;
}

function stepToken(input, i, state) {
  const ch = input[i] ?? "";
  if (ch === "'" || ch === '"') {
    const quoted = consumeQuoted(input, i, ch);
    state.token += quoted.text;
    return quoted.nextIdx;
  }
  if (/\s/.test(ch)) {
    state.flushToken();
    return i + 1;
  }
  if (ch === "\\" && i + 1 < input.length) {
    state.token += input[i + 1];
    return i + 2;
  }
  state.token += ch;
  return i + 1;
}

function tokenizeShell(input) {
  const segments = [];
  let current = [];
  const state = {
    token: "",
    flushToken() {
      if (state.token.length > 0) {
        current.push(state.token);
        state.token = "";
      }
    },
  };
  const flushSegment = () => {
    state.flushToken();
    if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  };

  for (let i = 0; i < input.length && segments.length < MAX_TOKENS; ) {
    const opLen = readOperatorLength(input, i);
    if (opLen > 0) {
      flushSegment();
      i += opLen;
    } else {
      i = stepToken(input, i, state);
    }
  }
  flushSegment();
  return segments;
}

function parseGitSubcommand(tokens) {
  let idx = 1;
  while (idx < tokens.length && idx < 32) {
    const tok = tokens[idx] ?? "";
    if (tok === "-C" || tok === "-c" || tok === "--git-dir" || tok === "--work-tree") {
      idx += 2;
      continue;
    }
    if (tok.startsWith("-")) {
      idx += 1;
      continue;
    }
    return { subcommand: tok, args: tokens.slice(idx + 1) };
  }
  return { subcommand: "", args: [] };
}

function hasShortNoVerify(arg) {
  return arg.startsWith("-") && !arg.startsWith("--") && arg.includes("n");
}

function checkGitCommit(args) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "-m" || arg === "--message" || arg === "-F" || arg === "--file") {
      i += 1;
      continue;
    }
    if (arg === "--no-verify" || arg === "-n" || hasShortNoVerify(arg)) {
      return "Blocked: `git commit --no-verify` / `-n` is prohibited by Muejam governance.";
    }
  }
  return null;
}

function isForceFlag(arg) {
  return arg === "--force" || arg === "-f";
}

function isMainRef(arg) {
  return arg === "main" || arg.endsWith(":main") || arg === "refs/heads/main";
}

function isForcePlusMain(arg) {
  return arg === "+main" || (arg.startsWith("+") && arg.endsWith(":main"));
}

function checkGitPush(args) {
  if (args.some(isForcePlusMain)) {
    return "Blocked: force-pushing (`+main` refspec) to `main` is prohibited.";
  }
  const hasForce = args.some(isForceFlag);
  const targetsMain = args.some(isMainRef);
  if (hasForce && targetsMain) {
    return "Blocked: force-pushing (`--force` / `-f`) to `main` is prohibited.";
  }
  return null;
}

function checkRmCommand(args) {
  const joined = args.join(" ");
  const hasRf = /(^|\s)(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)/.test(joined);
  const targetsRoot = /(^|\s)\/(\s|$)/.test(joined);
  return hasRf && targetsRoot ? "Blocked: destructive root filesystem delete (`rm -rf /`)." : null;
}

function checkSegment(tokens) {
  const cmd = (tokens[0] ?? "").split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  if (cmd === "git" || cmd === "git.exe") {
    const { subcommand, args } = parseGitSubcommand(tokens);
    if (subcommand === "commit") return checkGitCommit(args);
    if (subcommand === "push") return checkGitPush(args);
    return null;
  }
  return cmd === "rm" ? checkRmCommand(tokens.slice(1)) : null;
}

function evaluateCommand(commandLine) {
  for (const seg of tokenizeShell(commandLine)) {
    const reason = checkSegment(seg);
    if (reason) return { decision: "deny", reason };
  }
  return { decision: "allow" };
}

function main() {
  let raw = "";
  try {
    raw = readFileSync(0, "utf8");
  } catch {
    process.stdout.write('{"decision":"allow"}\n');
    return;
  }

  try {
    const payload = raw.trim() ? JSON.parse(raw) : {};
    const cmd = payload?.toolCall?.args?.CommandLine ?? "";
    const result =
      typeof cmd === "string" && cmd.length > 0 ? evaluateCommand(cmd) : { decision: "allow" };
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (err) {
    process.stderr.write(`[pre-tool-guard] ${err instanceof Error ? err.message : String(err)}\n`);
    process.stdout.write('{"decision":"allow"}\n');
  }
}

main();
