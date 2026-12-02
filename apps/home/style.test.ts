import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const html = readFileSync(fileURLToPath(new URL('../../index.html', import.meta.url)), 'utf8');
const css = /<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selector: m[1].trim().replace(/\s+/g, ' '),
  body: m[2],
}));

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('home stylesheet', () => {
  it('html/body background is a literal hex with luminance <= 0.05', () => {
    const rule = rules.find((r) => /^html\s*,\s*body$/.test(r.selector) || r.selector === 'body' || r.selector === 'html');
    const m = /background\s*:\s*(#[0-9a-fA-F]{6})\b/.exec(rule?.body ?? '');
    expect(m).not.toBeNull();
    expect(luminance(m![1])).toBeLessThanOrEqual(0.05);
  });

  it('declares scan-active and scan-pulse rules', () => {
    expect(css).toMatch(/\[data-scan-active="true"\]\s*\{[^}]+\}/);
    expect(css).toMatch(/\[data-scan-pulse="true"\]\s*\{[^}]+\}/);
  });

  it('the pulse rules come after every active rule', () => {
    const lastActive = rules.map((r, i) => (r.selector.includes('data-scan-active') ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    const firstPulse = rules.findIndex((r) => r.selector.includes('data-scan-pulse'));
    expect(lastActive).toBeGreaterThanOrEqual(0);
    expect(firstPulse).toBeGreaterThan(lastActive);
    expect(rules.slice(firstPulse).every((r) => r.selector.includes('data-scan-pulse'))).toBe(true);
  });

  it('pulse and active rules do not use transform', () => {
    for (const r of rules) {
      if (r.selector.includes('data-scan-')) expect(r.body).not.toMatch(/transform\s*:/);
    }
  });

  it('loads both fonts from Google Fonts with a fallback stack', () => {
    expect(html).toMatch(/<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*Atkinson\+Hyperlegible\+Next/);
    expect(html).toMatch(/<link[^>]+href="https:\/\/fonts\.googleapis\.com\/css2\?[^"]*Bricolage\+Grotesque/);
    expect(css).toContain('Verdana, "Segoe UI", sans-serif');
  });

  it('loads the home module and has no banned words', () => {
    expect(html).toContain('./apps/home/main.ts');
    expect(html.toLowerCase()).not.toMatch(/ouija|spirit board|planchette|talking board/);
  });

  it('does not use pointer-only styling hooks', () => {
    expect(css).not.toMatch(/:hover/);
  });
});
