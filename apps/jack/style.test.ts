import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const html = readFileSync(fileURLToPath(new URL('./index.html', import.meta.url)), 'utf8');
const css = (/<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

function ruleBody(selector: string): string {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' '));
    if (sels.includes(selector)) return m[2];
  }
  return '';
}

function px(selector: string, prop: string): number {
  const m = new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*(?:\\w+\\s+)?([\\d.]+)px`).exec(ruleBody(selector));
  return m ? Number(m[1]) : Number.NaN;
}

function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

describe('jack stylesheet', () => {
  // Requirement 12.2
  it('tool labels are at least 32px', () => {
    expect(px('#tools [data-scan-action]', 'font-size')).toBeGreaterThanOrEqual(32);
  });

  // Requirement 12.2
  it('status text is at least 32px', () => {
    expect(px('#status', 'font-size')).toBeGreaterThanOrEqual(32);
  });

  // Requirement 12.3
  it('active highlight outline is at least 6px', () => {
    expect(px('[data-scan-active="true"]', 'outline')).toBeGreaterThanOrEqual(6);
  });

  // Requirement 12.4
  it('page background is near-black', () => {
    const m = /background\s*:\s*(#[0-9a-fA-F]{6})/.exec(ruleBody('html') || ruleBody('body'));
    expect(m).not.toBeNull();
    expect(luminance(m![1])).toBeLessThanOrEqual(0.05);
  });

  // Requirement 12.6 (amended): tools are a rail beside the canvas in landscape, a top row in portrait.
  it('Req 12.6 (amended): #app declares grid-template-columns (rail) and a portrait media rule puts tools on top', () => {
    const app = ruleBody('#app');
    expect(app).toMatch(/display\s*:\s*grid/);
    expect(app).toMatch(/grid-template-columns\s*:\s*minmax\(300px,\s*26vw\)\s+1fr/);
    expect(app).toMatch(/height\s*:\s*100vh/);
    expect(ruleBody('#tools')).toMatch(/flex-direction\s*:\s*column/);
    expect(ruleBody('#tools')).toMatch(/grid-row\s*:\s*1\s*\/\s*span\s*2/);

    const portrait = /@media\s*\(orientation:\s*portrait\)\s*\{([\s\S]*?\})\s*\}/.exec(css)?.[1] ?? '';
    expect(portrait, 'portrait media rule').not.toBe('');
    const inPortrait = (sel: string): string =>
      [...portrait.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => m[1].trim() === sel)?.[2] ?? '';
    expect(inPortrait('#app')).toMatch(/grid-template-columns\s*:\s*1fr\s*;/);
    expect(inPortrait('#app')).toMatch(/grid-template-rows\s*:\s*auto\s+1fr\s+auto/);
    expect(inPortrait('#tools')).toMatch(/grid-row\s*:\s*1\s*;/);
  });

  it('the canvas is square, sized from its stage container, without object-fit', () => {
    expect(ruleBody('#stage')).toMatch(/container-type\s*:\s*size/);
    expect(ruleBody('#pumpkin')).toMatch(/width\s*:\s*min\(100cqw,\s*100cqh\)/);
    expect(ruleBody('#pumpkin')).toMatch(/aspect-ratio\s*:\s*1\s*\/\s*1/);
    expect(css).not.toMatch(/object-fit/);
  });

  it('tool labels have no text-shadow and wrap inside the rail', () => {
    const tool = ruleBody('#tools [data-scan-action]');
    expect(css).not.toMatch(/text-shadow\s*:\s*(?!none)/);
    expect(tool).toMatch(/white-space\s*:\s*normal/);
  });

  // Requirement 12.2: no opacity dimming on tools.
  it('never dims tools with opacity', () => {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (m[1].includes('#tools')) expect(m[2]).not.toMatch(/opacity\s*:/);
    }
  });

  it('lit page background is night #120810, and the canvas background matches the page', () => {
    const lit = /background\s*:\s*(#[0-9a-fA-F]{6})/.exec(ruleBody('body[data-lit="true"]'));
    expect(lit?.[1].toUpperCase()).toBe('#120810');
    expect(ruleBody('#pumpkin')).toMatch(/background\s*:\s*#26142B/i);
    expect(ruleBody('body[data-lit="true"] #pumpkin')).toMatch(/background\s*:\s*#120810/i);
  });

  // Requirement 12.7
  it('contains no Ouija-style wording', () => {
    const text = html.toLowerCase();
    for (const word of ['ouija', 'spirit board', 'planchette', 'talking board']) {
      expect(text).not.toContain(word);
    }
  });
});
