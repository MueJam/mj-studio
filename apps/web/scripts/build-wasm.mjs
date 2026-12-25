#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = resolve(HERE, "..");
const REPO_ROOT = resolve(WEB_ROOT, "..", "..");
const KERNEL_DIR = join(REPO_ROOT, "crates", "muejam-kernel");
const OUT_DIR = join(WEB_ROOT, "public", "wasm");
const MAX_GZIP_BYTES = 256_000;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: options.stdio ?? "pipe",
  });
  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`${command} ${args.join(" ")} failed (${result.status}).\n${detail}`);
  }
  return result.stdout ?? "";
}

function hasCommand(command, args = ["--version"]) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return result.status === 0;
}

function assertNoSerdeJson() {
  if (!hasCommand("cargo", ["tree", "--version"])) {
    throw new Error(
      "cargo tree is required to verify muejam-kernel has zero serde_json on wasm32-unknown-unknown.",
    );
  }
  const tree = run("cargo", [
    "tree",
    "-p",
    "muejam-kernel",
    "--target",
    "wasm32-unknown-unknown",
    "--edges",
    "normal",
    "--prefix",
    "none",
  ]);
  if (tree.trim().length === 0) {
    throw new Error("cargo tree returned empty output for muejam-kernel (wasm32-unknown-unknown).");
  }
  if (/^serde_json\s/m.test(tree)) {
    throw new Error("muejam-kernel dependency graph must not contain serde_json.");
  }
}

function buildWithWasmPack() {
  if (!hasCommand("wasm-pack", ["--version"])) return false;
  try {
    run("wasm-pack", [
      "build",
      relative(REPO_ROOT, KERNEL_DIR),
      "--target",
      "web",
      "--release",
      "--out-dir",
      OUT_DIR,
      "--out-name",
      "muejam_kernel",
    ]);
    return true;
  } catch (error) {
    console.warn(
      `wasm-pack build failed; trying cargo+wasm-bindgen fallback: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
    );
    return false;
  }
}

function buildWithCargoWasmBindgen() {
  if (!hasCommand("wasm-bindgen", ["--version"])) return false;
  run("cargo", [
    "build",
    "-p",
    "muejam-kernel",
    "--target",
    "wasm32-unknown-unknown",
    "--release",
    "--lib",
  ]);
  mkdirSync(OUT_DIR, { recursive: true });
  const wasmInput = join(
    REPO_ROOT,
    "target",
    "wasm32-unknown-unknown",
    "release",
    "muejam_kernel.wasm",
  );
  run("wasm-bindgen", [
    "--target",
    "web",
    "--out-dir",
    OUT_DIR,
    "--out-name",
    "muejam_kernel",
    wasmInput,
  ]);
  return true;
}

function verifyOutput() {
  const jsPath = join(OUT_DIR, "muejam_kernel.js");
  const wasmPath = join(OUT_DIR, "muejam_kernel_bg.wasm");
  if (!existsSync(jsPath) || !existsSync(wasmPath)) {
    throw new Error("wasm-pack did not emit muejam_kernel.js and muejam_kernel_bg.wasm.");
  }
  const wasmBytes = readFileSync(wasmPath);
  const gzipBytes = gzipSync(wasmBytes).length;
  if (gzipBytes > MAX_GZIP_BYTES) {
    rmSync(OUT_DIR, { recursive: true, force: true });
    throw new Error(
      `muejam_kernel_bg.wasm gzip size ${gzipBytes} bytes exceeds ${MAX_GZIP_BYTES} bytes.`,
    );
  }
  const rawKib = (statSync(wasmPath).size / 1024).toFixed(1);
  const gzipKib = (gzipBytes / 1024).toFixed(2);
  console.log(
    `WASM staged: ${relative(REPO_ROOT, OUT_DIR)}/muejam_kernel.js + muejam_kernel_bg.wasm (${rawKib} KiB raw, ${gzipKib} KiB gz <= ${MAX_GZIP_BYTES} B)`,
  );
}

function main() {
  console.log(
    `wasm-pack: ${hasCommand("wasm-pack", ["--version"]) ? "available" : "not found (using cargo+wasm-bindgen fallback)"}`,
  );
  assertNoSerdeJson();
  const trackedProbePath = join(OUT_DIR, "csp-probe.txt");
  const trackedProbe = existsSync(trackedProbePath) ? readFileSync(trackedProbePath) : null;
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });
  if (trackedProbe !== null) writeFileSync(trackedProbePath, trackedProbe);
  if (!buildWithWasmPack() && !buildWithCargoWasmBindgen()) {
    throw new Error("Neither wasm-pack nor wasm-bindgen is available on PATH.");
  }
  if (trackedProbe !== null) writeFileSync(trackedProbePath, trackedProbe);
  verifyOutput();
}

main();
