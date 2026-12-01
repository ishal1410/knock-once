// Minimal ambient types for the Node built-ins used by kit tests.
// Stands in for @types/node, which is not installed.

declare module 'node:fs' {
  export interface Dirent {
    name: string;
    isDirectory(): boolean;
  }
  export interface Stats {
    isDirectory(): boolean;
  }
  export function existsSync(path: string): boolean;
  export function statSync(path: string): Stats;
  export function readFileSync(path: string | URL, encoding: 'utf8'): string;
  export function readdirSync(path: string, options: { withFileTypes: true }): Dirent[];
}

declare module 'node:path' {
  export function join(...parts: string[]): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string | URL): string;
}
