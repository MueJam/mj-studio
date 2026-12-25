function pushEntries(entries: readonly [string, unknown][], out: Array<[string, string]>): void {
  for (const [key, value] of entries) {
    collectLeafStrings(value, key, out);
  }
}

export function collectLeafStrings(
  node: unknown,
  path = "",
  out: Array<[string, string]> = [],
): Array<[string, string]> {
  if (typeof node === "string") {
    out.push([path, node]);
    return out;
  }
  if (Array.isArray(node)) {
    const entries = node.map((item, idx): [string, unknown] => [`${path}[${idx}]`, item]);
    pushEntries(entries, out);
    return out;
  }
  if (typeof node === "object" && node !== null) {
    const entries = Object.entries(node).map(([k, v]): [string, unknown] => [
      path.length > 0 ? `${path}.${k}` : k,
      v,
    ]);
    pushEntries(entries, out);
  }
  return out;
}
