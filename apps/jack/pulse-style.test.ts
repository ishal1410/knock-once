// scan-kit Requirement 11.3: an accepted press shows a visible Rap_Pulse.
// The registry sets data-scan-pulse="true" on the pressed element; JACK must style it.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? '';

type Rule = { selectors: string[]; body: string; index: number };
const rules: Rule[] = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
  body: m[2],
  index: m.index ?? 0,
}));

// Every place a press can land: grid cells and rows on the canvas, tool items, the tools row.
const SCOPES = [
  '#overlay [data-scan-action]',
  '#overlay [data-scan-group]',
  '#tools [data-scan-action]',
  '#tools',
];

describe('JACK Rap_Pulse style (scan-kit Requirement 11.3)', () => {
  const lastActive = Math.max(
    ...rules.filter((r) => r.selectors.some((s) => s.includes('data-scan-active'))).map((r) => r.index),
  );

  for (const scope of SCOPES) {
    it(`styles a pulsed element in ${scope}`, () => {
      const rule = rules.find((r) =>
        r.selectors.some((s) => s.startsWith(scope) && s.slice(scope.length).startsWith('[data-scan-pulse="true"]')),
      );
      expect(rule, `no [data-scan-pulse="true"] rule for ${scope}`).toBeDefined();
      // Visible: changes the fill and draws a ring, not only a transition or nothing.
      expect(rule!.body).toMatch(/background(-color)?\s*:/);
      expect(rule!.body).toMatch(/(outline|box-shadow)\s*:/);
      // Comes after the active rules so it wins when an element is both active and pulsed.
      expect(rule!.index).toBeGreaterThan(lastActive);
    });
  }
});
