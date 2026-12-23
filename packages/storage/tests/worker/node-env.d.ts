// Scoped strictly to `tests/worker/` so `packages/storage/src/` remains 100% Web-standard.
declare module "node:fs" {
  export interface Dirent {
    readonly name: string;
    isDirectory(): boolean;
    isFile(): boolean;
  }
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[];
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:path" {
  export function join(...paths: string[]): string;
}

interface ImportMeta {
  readonly dirname: string;
}
