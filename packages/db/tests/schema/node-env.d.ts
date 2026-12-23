// Scoped strictly to `tests/schema/` so `packages/db/src/` remains 100% Web-standard.
declare module "node:fs" {
  export function readdirSync(path: string): string[];
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:path" {
  export function join(...paths: string[]): string;
}

interface ImportMeta {
  readonly dirname: string;
}
