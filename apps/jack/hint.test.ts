import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFakeDom } from '../../kit/test/fake-dom.ts';
import type { FakeDom } from '../../kit/test/fake-dom.ts';
import { mountJack } from './app.ts';

const html = readFileSync(fileURLToPath(new URL('./index.html', import.meta.url)), 'utf8');
const css = (/<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector)) return m[2];
  }
  return '';
}

function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

const hintTag = /<p\b([^>]*\bid="hint"[^>]*)>([^<]*)<\/p>/.exec(html);

describe('jack how-to hint', () => {
  it('exists as plain text', () => {
    expect(hintTag).not.toBeNull();
    expect(hintTag![2].trim()).toBe(
      'Press Space or your switch: once to pick a row, again to pick a tool or square.',
    );
  });

  it('is a separate element from #status, which stays empty in markup', () => {
    expect(html).toMatch(/<div id="status"[^>]*><\/div>/);
  });

  it('is not scannable', () => {
    expect(hintTag![1]).not.toMatch(/data-scan/);
  });

  it('is at least 24px with at least 7:1 contrast on the page background', () => {
    const body = ruleBody('#hint');
    const size = /font-size\s*:\s*([\d.]+)px/.exec(body);
    expect(size).not.toBeNull();
    expect(Number(size![1])).toBeGreaterThanOrEqual(24);
    const fg = /(?:^|[;\s])color\s*:\s*(#[0-9a-fA-F]{6})/.exec(body);
    const bg = /background\s*:\s*(#[0-9a-fA-F]{6})/.exec(ruleBody('html') || ruleBody('body'));
    expect(fg).not.toBeNull();
    expect(bg).not.toBeNull();
    const [a, b] = [luminance(fg![1]), luminance(bg![1])].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(7);
  });
});

describe('jack scan items', () => {
  let dom: FakeDom;
  beforeEach(() => {
    dom = installFakeDom();
  });
  afterEach(() => dom.uninstall());

  it('still has 107 scan items', () => {
    const el = () => dom.document.createElement('div');
    const app = mountJack({
      document: dom.document,
      url: { createObjectURL: () => '', revokeObjectURL: () => {} },
      canvas: {
        getContext: () => null,
        toBlob: () => {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
      } as any,
      tools: el(),
      overlay: el(),
      status: el(),
    });
    expect(app.rows.reduce((n, r) => n + r.items.length, 0)).toBe(107);
    app.scanner.destroy();
  });
});
