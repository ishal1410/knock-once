import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const html = readFileSync(fileURLToPath(new URL('./index.html', import.meta.url)), 'utf8');
const css = /<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';

function ruleBody(selector: string): string {
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(re)) {
    if (m[1].trim().replace(/\s+/g, ' ') === selector) return m[2];
  }
  return '';
}

function vh(selector: string, prop: string): number {
  const m = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*([\\d.]+)vh`).exec(ruleBody(selector));
  return m ? Number(m[1]) : Number.NaN;
}

describe('rapping-table stylesheet', () => {
  // Requirements 4.4, 10.1
  it('Text_Bar font size is at least 6vh', () => {
    expect(vh('#text-bar', 'font-size')).toBeGreaterThanOrEqual(6);
  });

  // Requirement 10.2
  it('items have font size of at least 3vh', () => {
    expect(vh('[data-scan-action]', 'font-size')).toBeGreaterThanOrEqual(3);
  });

  // Requirements 8.4, 10.1
  it('Spoken_Banner font size is at least 8vh', () => {
    expect(vh('#spoken-banner', 'font-size')).toBeGreaterThanOrEqual(8);
  });

  // Requirements 2.2, 10.3
  it('declares rules for data-scan-active and data-scan-pulse', () => {
    expect(css).toMatch(/\[data-scan-active="true"\]\s*\{[^}]+\}/);
    expect(css).toMatch(/\[data-scan-pulse="true"\]\s*\{[^}]+\}/);
  });

  it('page declares the required elements', () => {
    for (const id of ['text-bar', 'spoken-banner', 'rows']) {
      expect(html).toContain(`id="${id}"`);
    }
  });
});
