import { extractPlaceholders } from "./format";

export interface ParityReport {
  readonly missingInAr: readonly string[];
  readonly extraInAr: readonly string[];
  readonly emptyValues: readonly string[];
  readonly placeholderMismatches: readonly string[];
  readonly typeMismatches: readonly string[];
}

interface MutableParityReport {
  missingInAr: string[];
  extraInAr: string[];
  emptyValues: string[];
  placeholderMismatches: string[];
  typeMismatches: string[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function compareStrings(
  enValue: string,
  arValue: string,
  path: string,
  report: MutableParityReport,
): void {
  if (enValue.trim().length === 0) report.emptyValues.push(`en:${path}`);
  if (arValue.trim().length === 0) report.emptyValues.push(`ar:${path}`);
  const enTokens = extractPlaceholders(enValue);
  const arTokens = extractPlaceholders(arValue);
  if (enTokens.join("|") !== arTokens.join("|")) {
    report.placeholderMismatches.push(
      `${path} (en=[${enTokens.join(",")}] ar=[${arTokens.join(",")}])`,
    );
  }
}

function walkArray(
  enArr: readonly unknown[],
  arArr: readonly unknown[],
  path: string,
  report: MutableParityReport,
): void {
  if (enArr.length !== arArr.length) {
    report.typeMismatches.push(`${path} (length en=${enArr.length} ar=${arArr.length})`);
    return;
  }
  for (let i = 0; i < enArr.length; i += 1) {
    walkPair(enArr[i], arArr[i], `${path}[${i}]`, report);
  }
}

function joinPath(base: string, key: string): string {
  return base.length > 0 ? `${base}.${key}` : key;
}

function recordExtraKeys(
  enKeys: ReadonlySet<string>,
  arKeys: ReadonlySet<string>,
  path: string,
  extraInAr: string[],
): void {
  for (const key of arKeys) {
    if (!enKeys.has(key)) extraInAr.push(joinPath(path, key));
  }
}

function walkObject(
  enObj: Record<string, unknown>,
  arObj: Record<string, unknown>,
  path: string,
  report: MutableParityReport,
): void {
  const arKeys = new Set(Object.keys(arObj));
  const enKeys = new Set(Object.keys(enObj));
  for (const key of enKeys) {
    const childPath = joinPath(path, key);
    if (!arKeys.has(key)) report.missingInAr.push(childPath);
    else walkPair(enObj[key], arObj[key], childPath, report);
  }
  recordExtraKeys(enKeys, arKeys, path, report.extraInAr);
}

function walkPair(enNode: unknown, arNode: unknown, path: string, report: MutableParityReport) {
  if (typeof enNode === "string" && typeof arNode === "string") {
    compareStrings(enNode, arNode, path, report);
    return;
  }
  if (Array.isArray(enNode) && Array.isArray(arNode)) {
    walkArray(enNode, arNode, path, report);
    return;
  }
  if (isPlainObject(enNode) && isPlainObject(arNode)) {
    walkObject(enNode, arNode, path, report);
    return;
  }
  if (typeof enNode !== typeof arNode || Array.isArray(enNode) !== Array.isArray(arNode)) {
    report.typeMismatches.push(`${path} (en=${typeof enNode} ar=${typeof arNode})`);
  }
}

export function checkDictionaryParity(en: unknown, ar: unknown): ParityReport {
  const report: MutableParityReport = {
    missingInAr: [],
    extraInAr: [],
    emptyValues: [],
    placeholderMismatches: [],
    typeMismatches: [],
  };
  walkPair(en, ar, "", report);
  return report;
}

export function isParityClean(report: ParityReport): boolean {
  return (
    report.missingInAr.length === 0 &&
    report.extraInAr.length === 0 &&
    report.emptyValues.length === 0 &&
    report.placeholderMismatches.length === 0 &&
    report.typeMismatches.length === 0
  );
}
