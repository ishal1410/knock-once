import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const kitDir = new URL('.', import.meta.url);
const kitPath = (name: string): string => new URL(name, kitDir).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const registrySource = readFileSync(new URL('./registry.ts', import.meta.url), 'utf8');
const lines = registrySource.split('\n');

// Built from parts so this file never contains the banned words it searches for.
const DOM_PACKAGES = ['js' + 'dom', 'happy' + '-dom'];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe('registry source scan', () => {
  // Requirement 18.1
  it('registers no pointer, mouse, touch, drag, drop or click listeners', () => {
    const re = /addEventListener\s*\(\s*(['"`])(pointer|mouse|touch|drag|drop|click)/i;
    const hits = lines.flatMap((l, i) => (re.test(l) ? [`registry.ts:${i + 1}: ${l.trim()}`] : []));
    expect(hits).toEqual([]);
  });

  // Requirement 18.2
  it('never sets the draggable attribute or property', () => {
    const hits = lines.flatMap((l, i) => (l.includes('draggable') ? [`registry.ts:${i + 1}`] : []));
    expect(hits).toEqual([]);
  });

  // Requirement 18.4
  it('imports sibling modules with relative paths ending in .ts', () => {
    const specs = [...registrySource.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const relative = specs.filter((s) => s.startsWith('.'));
    expect(relative.length).toBeGreaterThan(0);
    expect(relative.filter((s) => !s.endsWith('.ts'))).toEqual([]);
  });

  // Requirement 13.2
  it('package.json lists no DOM emulation package', () => {
    const pkg = readFileSync(new URL('../package.json', import.meta.url), 'utf8');
    for (const name of DOM_PACKAGES) expect(pkg).not.toContain(name);
  });

  // Requirement 13.2
  it('no file under kit/ mentions a DOM emulation package', () => {
    const hits: string[] = [];
    for (const file of walk(kitPath('.'))) {
      if (!/\.(ts|js)$/.test(file)) continue;
      const text = readFileSync(file, 'utf8');
      for (const name of DOM_PACKAGES) if (text.includes(name)) hits.push(`${file}: ${name}`);
    }
    expect(hits).toEqual([]);
  });
});
