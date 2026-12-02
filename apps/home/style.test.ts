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

function specificity(selector: string): number {
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const classes = (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const tags = (selector.replace(/\[[^\]]*\]/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return ids * 100 + classes * 10 + tags;
}

/** Tag, id and classes of the element with the given id, read from the page markup. */
function elementTokens(id: string): Set<string> {
  const m = new RegExp(`<(\\w+)([^>]*\\bid="${id}"[^>]*)>`).exec(html);
  expect(m, `element #${id} exists`).not.toBeNull();
  const cls = /\bclass="([^"]*)"/.exec(m![2])?.[1].split(/\s+/).filter(Boolean) ?? [];
  return new Set([m![1].toLowerCase(), `#${id}`, ...cls.map((c) => `.${c}`)]);
}

/** Rules made only of plain tag/id/class tokens that all apply to the element. */
function plainRulesFor(id: string) {
  const tokens = elementTokens(id);
  return rules
    .map((r, index) => ({ ...r, index }))
    .filter((r) => {
      const parts = r.selector.match(/[.#]?[\w-]+/g) ?? [];
      return parts.join('') === r.selector && parts.every((p) => tokens.has(p));
    });
}

describe('home scan states win on every scanned item (D1)', () => {
  const activeBase = rules.findIndex((r) => r.selector === '[data-scan-active="true"]');
  const pulseBase = rules.findIndex((r) => r.selector === '[data-scan-pulse="true"]');

  it('active rule is the candle fill with ink text, pulse is verdigris', () => {
    expect(rules[activeBase].body).toMatch(/background\s*:\s*#FFE680/i);
    expect(rules[activeBase].body).toMatch(/color\s*:\s*#1B0A17/i);
    expect(rules[pulseBase].body).toMatch(/background\s*:\s*#6FD0BC/i);
    expect(rules[pulseBase].body).toMatch(/color\s*:\s*#1B0A17/i);
    expect(pulseBase).toBeGreaterThan(activeBase);
  });

  for (const id of ['door-rt', 'door-jack', 'speed']) {
    it(`#${id}: no own rule beats or follows the active and pulse rules`, () => {
      const own = plainRulesFor(id);
      expect(own.length).toBeGreaterThan(0);
      for (const r of own) {
        expect(specificity(r.selector), r.selector).toBeLessThanOrEqual(specificity('[data-scan-active="true"]'));
        expect(r.index, r.selector).toBeLessThan(activeBase);
      }
    });
  }

  it('the speed item is not styled through its id', () => {
    for (const r of rules) {
      if (/#speed\b/.test(r.selector)) expect(r.selector).toContain('data-scan-');
    }
  });
});

describe('home fits the width at any size (D2)', () => {
  const body = (sel: string) => rules.find((r) => r.selector === sel)?.body ?? '';
  const fontSize = (sel: string) => /font-size\s*:\s*([^;]+);/.exec(body(sel))?.[1] ?? '';

  it('page grid and door grid use minmax(0, ...) tracks so content cannot widen them', () => {
    expect(body('main')).toMatch(/grid-template-columns\s*:\s*minmax\(0,\s*1fr\)/);
    expect(body('.doors')).toMatch(/grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*1fr\)/);
  });

  it('portrait rule keeps a single minmax(0, 1fr) column', () => {
    const block = /@media\s*\(max-aspect-ratio:\s*3\/4\)\s*\{([\s\S]*?)\n      \}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s*;/);
  });

  it('door grid, doors and door art can shrink below their content width', () => {
    expect(body('.doors')).toMatch(/min-width\s*:\s*0\b/);
    expect(body('.door')).toMatch(/min-width\s*:\s*0\b/);
    expect(body('.door')).toMatch(/max-width\s*:\s*100%/);
    expect(body('.door svg')).toMatch(/(?:^|[;\s])width\s*:\s*100%/);
    expect(body('.door svg')).toMatch(/max-width\s*:\s*100%/);
    expect(body('.door svg')).toMatch(/min-width\s*:\s*0\b/);
    expect(body('.door svg')).not.toMatch(/(?:^|[;\s])width\s*:\s*\d+(?:px|vw|vh)/);
  });

  it('large text is capped by the viewport width as well as the height', () => {
    for (const sel of ['h1', '.door-title', '.pill']) {
      expect(fontSize(sel), sel).toMatch(/^(?:min|clamp)\(.*vh.*vw|^(?:min|clamp)\(.*vw.*vh/);
    }
  });

  it('long words wrap instead of overflowing', () => {
    expect(body('h1')).toMatch(/overflow-wrap\s*:\s*anywhere|overflow-wrap\s*:\s*break-word/);
    expect(body('.pill')).toMatch(/max-width\s*:\s*100%/);
  });
});

describe('Jack door art is a five-lobe pumpkin (D3)', () => {
  const svg = /<a[^>]*id="door-jack"[\s\S]*?(<svg[\s\S]*?<\/svg>)/.exec(html)?.[1] ?? '';
  const shapes = svg.match(/<(?:path|ellipse|circle|rect|polygon|polyline|line)\b[^>]*>/g) ?? [];
  const outline = shapes.find((s) => /\bd="M[^"]*Z"/.test(s)) ?? '';
  const outlineD = /\bd="([^"]*)"/.exec(outline)?.[1] ?? '';

  it('has at most about 10 shapes, stroke currentColor, and no full ellipses', () => {
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapes.length).toBeLessThanOrEqual(10);
    expect(svg).toContain('stroke="currentColor"');
    expect(svg).not.toMatch(/<ellipse|<circle/);
  });

  it('has one closed outline with five lobes (five top arcs)', () => {
    expect(outlineD).not.toBe('');
    expect((outlineD.match(/\bM/g) ?? []).length).toBe(1);
    const top = outlineD.split(/Q132 142/)[0];
    expect((top.match(/Q/g) ?? []).length).toBe(5);
  });

  it('rib curves start and end on the outline', () => {
    const ribs = shapes.map((s) => /\bd="([^"]*)"/.exec(s)?.[1] ?? '').find((d) => (d.match(/\bM/g) ?? []).length === 4) ?? '';
    expect(ribs).not.toBe('');
    for (const sub of ribs.split(/(?=M)/)) {
      const nums = sub.match(/-?\d+(?:\.\d+)?/g)!.map(Number);
      expect(nums).toHaveLength(6);
      const start = `${nums[0]} ${nums[1]}`;
      const end = `${nums[4]} ${nums[5]}`;
      expect(outlineD, start).toContain(start);
      expect(outlineD, end).toContain(end);
    }
  });

  it('has a curved stem, two triangle eyes and a grin', () => {
    expect(shapes.some((s) => /\bd="M[^"]*Q[^"]*"/.test(s) && !/Z"/.test(s) && !/M\d+ \d+ Q[^M]*M/.test(s))).toBe(true);
    const triangles = shapes.filter((s) => /\bd="M[\d. -]+L[\d. -]+L[\d. -]+Z"/.test(s));
    expect(triangles).toHaveLength(2);
  });
});
