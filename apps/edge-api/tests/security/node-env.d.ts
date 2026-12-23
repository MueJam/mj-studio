// Scoped strictly to `tests/security/` so `src/` stays Web-standard (zero Node types).
declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:path" {
  export function join(...paths: string[]): string;
}

interface ImportMeta {
  readonly dirname: string;
}
