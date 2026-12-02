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

  describe('labels fit the phone width (390 px) as well as desktop', () => {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const all = [...plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selector: m[1].trim().replace(/\s+/g, ' ').replace(/^@media[^{]*$/, ''),
      body: m[2],
      index: m.index ?? 0,
    }));
    const narrow = /@media\s*\(max-width:\s*700px\)\s*\{([\s\S]*?\})\s*\}/.exec(plain)?.[1] ?? '';
    const narrowBody = (sel: string): string =>
      [...narrow.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].trim().replace(/\s+/g, ' ') === sel)?.[2] ?? '';
    /** The last top-level rule for `sel` and its font-size value. */
    const fontOf = (sel: string): string => {
      const r = all.filter((x) => x.selector === sel).at(-1);
      return /font-size\s*:\s*([^;]+);/.exec(r?.body ?? '')?.[1].trim() ?? '';
    };
    const capped = /^min\(\s*[\d.]+vh\s*,\s*[\d.]+vw\s*\)$/;

    it('text bar, banner, items, letters and the long phrase cap their size by the viewport width', () => {
      expect(fontOf('#app > #text-bar')).toMatch(capped);
      expect(fontOf('#app > #spoken-banner')).toMatch(capped);
      expect(fontOf('#rows [data-scan-action]')).toMatch(capped);
      expect(fontOf('#rows [data-scan-group^="letters-"] [data-scan-action]')).toMatch(capped);
      expect(fontOf('#rows [data-scan-action="phrase-call"]')).toMatch(capped);
    });

    it('the capped rules keep the desktop sizes the tests above pin (vh part unchanged)', () => {
      const vhOf = (s: string) => Number(/min\(\s*([\d.]+)vh/.exec(s)?.[1]);
      expect(vhOf(fontOf('#app > #text-bar'))).toBe(vh('#text-bar', 'font-size'));
      expect(vhOf(fontOf('#app > #spoken-banner'))).toBe(vh('#spoken-banner', 'font-size'));
      expect(vhOf(fontOf('#rows [data-scan-action]'))).toBe(vh('[data-scan-action]', 'font-size'));
    });

    it('the empty text bar starts at the left and may wrap, so the placeholder is never cut off', () => {
      const body = ruleBody('#text-bar[data-empty="true"]');
      expect(body).toMatch(/justify-content\s*:\s*flex-start/);
      expect(body).toMatch(/white-space\s*:\s*normal/);
    });

    it('item labels and the banner wrap instead of being clipped', () => {
      expect(all.find((r) => r.selector === '#rows [data-scan-action]')?.body).toMatch(/overflow-wrap\s*:\s*anywhere/);
      expect(all.find((r) => r.selector === '#app > #spoken-banner')?.body).toMatch(/white-space\s*:\s*normal/);
    });

    it('on a narrow screen the phrases row wraps onto two lines', () => {
      expect(narrowBody('[data-scan-group="phrases"]')).toMatch(/flex-wrap\s*:\s*wrap/);
      expect(narrowBody('[data-scan-group="phrases"] [data-scan-action]')).toMatch(/flex\s*:\s*1 1 28%/);
    });
  });

  it('page declares the required elements', () => {
    for (const id of ['text-bar', 'spoken-banner', 'rows']) {
      expect(html).toContain(`id="${id}"`);
    }
  });
});
