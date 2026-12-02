import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

export interface LintHit {
  file: string;
  line: number;
}

// Built from parts so this file never contains the banned word it searches for.
const DRAGGABLE = 'drag' + 'gable';

const LISTENER_RE = /addEventListener\(\s*(['"`])(?:(?:pointer|mouse|touch|drag)\w*|drop)\1/i;
const HANDLER_RE = /\.on(?:pointer|mouse|drag)\w*\s*=/;

/** Returns every match of the three rules, with 1-based line numbers. */
export function lintSource(path: string, text: string): LintHit[] {
  const hits: LintHit[] = [];
  text.split(/\r\n|\r|\n/).forEach((l, i) => {
    if (LISTENER_RE.test(l) || l.includes(DRAGGABLE) || HANDLER_RE.test(l)) {
      hits.push({ file: path, line: i + 1 });
    }
  });
  return hits;
}

function collectTs(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return collectTs(p);
    return e.name.endsWith('.ts') ? [p] : [];
  });
}

/** Lints every .ts file under dir. Throws an Error naming the path if dir or a file is unreadable. */
export function lintDir(dir: string): LintHit[] {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    throw new Error(`lint: directory missing or unreadable: ${dir}`);
  }
  return collectTs(dir).flatMap((file) => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      throw new Error(`lint: file unreadable: ${file}`);
    }
    return lintSource(file, text);
  });
}

const appsDir = fileURLToPath(new URL('../apps', import.meta.url));

describe('scan lint', () => {
  // Requirements 14.1 to 14.7
  it('no pointer-only handlers in apps', () => {
    const hits = lintDir(appsDir);
    expect(hits.map((h) => `${h.file}:${h.line}`)).toEqual([]);
  });

  it('covers apps/home and finds it clean', () => {
    const homeDir = join(appsDir, 'home');
    const files = collectTs(homeDir).map((f) => f.replace(/\\/g, '/'));
    expect(files.some((f) => f.endsWith('apps/home/home.ts'))).toBe(true);
    expect(files.some((f) => f.endsWith('apps/home/main.ts'))).toBe(true);
    expect(lintDir(homeDir)).toEqual([]);
  });

  it('passes a clean file', () => {
    expect(lintSource('a.ts', "window.addEventListener('keydown', f);\nconst x = 1;")).toEqual([]);
  });

  it('flags a pointermove listener with its line', () => {
    const src = "const a = 1;\nel.addEventListener('pointermove', f);";
    expect(lintSource('a.ts', src)).toEqual([{ file: 'a.ts', line: 2 }]);
  });

  it('flags double-quote, backtick, mixed-case and drop listeners', () => {
    const src = ['x.addEventListener("touchstart", f)', 'x.addEventListener(`MouseDown`, f)', 'x.addEventListener( `DROP`, f)'].join('\n');
    expect(lintSource('a.ts', src).map((h) => h.line)).toEqual([1, 2, 3]);
  });

  it('flags the draggable text', () => {
    expect(lintSource('a.ts', `a\nel.${DRAGGABLE} = true;`)).toEqual([{ file: 'a.ts', line: 2 }]);
  });

  it('flags on-handler property assignments', () => {
    expect(lintSource('a.ts', 'element.onmousedown = f;')).toEqual([{ file: 'a.ts', line: 1 }]);
  });

  it('reports every match, not only the first', () => {
    const src = ["a.addEventListener('dragover', f);", 'ok();', 'b.onpointerup = g;', `c.${DRAGGABLE} = 1;`].join('\n');
    expect(lintSource('a.ts', src).map((h) => h.line)).toEqual([1, 3, 4]);
  });

  it('fails naming the path when the directory is missing', () => {
    const missing = join(appsDir, 'does-not-exist');
    expect(() => lintDir(missing)).toThrow(missing);
  });
});
