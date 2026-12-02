import { describe, expect, it } from 'vitest';
import { drawPumpkin } from './render.ts';
import type { DrawTarget } from './render.ts';

type Call = { op: string; args: unknown[] };

/**
 * Fake 2D context that records every call and every fillStyle/strokeStyle/lineWidth write,
 * and counts reads of any of those three properties.
 */
function makeFakeCtx(width = 400, height = 400) {
  const calls: Call[] = [];
  let style = '';
  let stroke = '';
  let lineWidth = 1;
  let styleReads = 0;
  const rec =
    (op: string) =>
    (...args: unknown[]) =>
      void calls.push({ op, args });
  const ctx = {
    canvas: { width, height },
    get fillStyle(): string {
      styleReads++;
      return style;
    },
    set fillStyle(v: string) {
      style = v;
      calls.push({ op: 'fillStyle', args: [v] });
    },
    get strokeStyle(): string {
      styleReads++;
      return stroke;
    },
    set strokeStyle(v: string) {
      stroke = v;
      calls.push({ op: 'strokeStyle', args: [v] });
    },
    get lineWidth(): number {
      styleReads++;
      return lineWidth;
    },
    set lineWidth(v: number) {
      lineWidth = v;
      calls.push({ op: 'lineWidth', args: [v] });
    },
    fillRect: rec('fillRect'),
    clearRect: rec('clearRect'),
    save: rec('save'),
    restore: rec('restore'),
    beginPath: rec('beginPath'),
    ellipse: rec('ellipse'),
    fill: rec('fill'),
    stroke: rec('stroke'),
    moveTo: rec('moveTo'),
    quadraticCurveTo: rec('quadraticCurveTo'),
    closePath: rec('closePath'),
  };
  return { ctx: ctx as unknown as DrawTarget, calls, reads: () => styleReads };
}

/** [h, s, l] from an `hsl(h, s%, l%)` string. */
function parseHsl(s: string): [number, number, number] {
  const m = /^hsl\(\s*([\d.]+),\s*([\d.]+)%,\s*([\d.]+)%\)$/.exec(s);
  if (!m) throw new Error(`not an hsl() colour: ${s}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function hslToRgb([h, s, l]: [number, number, number]): [number, number, number] {
  const S = s / 100;
  const L = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = S * Math.min(L, 1 - L);
  const f = (n: number) => L - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** fillStyle in force at each `fill` op. */
function fillsByStyle(calls: Call[]): string[] {
  let current = '';
  const out: string[] = [];
  for (const c of calls) {
    if (c.op === 'fillStyle') current = String(c.args[0]);
    if (c.op === 'fill') out.push(current);
  }
  return out;
}

const BODY = 'hsl(26, 90%, 42%)';
// Exact HSL forms of the page colours velvet #26142B and night #120810, so no canvas edge shows.
const VELVET = 'hsl(287, 36.5%, 12.35%)';
const NIGHT = 'hsl(312, 38.5%, 5.1%)';

/** [x, y, rx, ry] of every ellipse drawn. */
function ellipses(calls: Call[]): number[][] {
  return calls.filter((c) => c.op === 'ellipse').map((c) => (c.args as number[]).slice(0, 4));
}

const styles = (calls: Call[]) => calls.filter((c) => c.op === 'fillStyle').map((c) => String(c.args[0]));
const isHalo = (s: string) => s.startsWith('hsla(');
const isBright = (s: string) => s.startsWith('hsl(48,');
const isDark = (s: string) => s.startsWith('hsl(20,');
const fillRects = (calls: Call[]) => calls.filter((c) => c.op === 'fillRect').length;

const carved = new Set(['2-3', '3-3', '5-5']);

describe('drawPumpkin', () => {
  it('lit state draws bright cells and a halo', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved, lit: true });
    const s = styles(calls);
    expect(s.filter(isBright)).toHaveLength(carved.size);
    expect(s.some(isHalo)).toBe(true);
    expect(s.some(isDark)).toBe(false);
  });

  it('unlit state draws dark cells and no halo', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved, lit: false });
    const s = styles(calls);
    expect(s.filter(isDark)).toHaveLength(carved.size);
    expect(s.some(isHalo)).toBe(false);
    expect(s.some(isBright)).toBe(false);
  });

  it('lit halo is drawn even when carved is empty', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved: new Set(), lit: true });
    const s = styles(calls);
    expect(s.some(isHalo)).toBe(true);
    expect(s.some(isBright)).toBe(false);
  });

  it('unlit with empty carved draws no halo and no cells', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved: new Set(), lit: false });
    const s = styles(calls);
    expect(s.some(isHalo) || s.some(isBright) || s.some(isDark)).toBe(false);
    expect(fillRects(calls)).toBeGreaterThan(0);
  });

  it('two calls with the same state produce identical call lists', () => {
    for (const lit of [true, false]) {
      const a = makeFakeCtx();
      const b = makeFakeCtx();
      drawPumpkin(a.ctx, { carved, lit });
      drawPumpkin(b.ctx, { carved, lit });
      expect(b.calls).toEqual(a.calls);
      // Repeat on the same context: second pass equals the first.
      const n = a.calls.length;
      drawPumpkin(a.ctx, { carved, lit });
      expect(a.calls.slice(n)).toEqual(a.calls.slice(0, n));
    }
  });

  it('never reads back from the context', () => {
    for (const lit of [true, false]) {
      const { ctx, reads } = makeFakeCtx();
      drawPumpkin(ctx, { carved, lit });
      expect(reads()).toBe(0);
    }
  });
});

describe('five-lobe pumpkin (docs/DESIGN.md 5.3)', () => {
  // Requirement 12.1
  it('body fill hsl(26, 90%, 42%) is inside the Req 12.1 range and fills the five lobes', () => {
    const [h, s, l] = parseHsl(BODY);
    expect(h).toBeGreaterThanOrEqual(20);
    expect(h).toBeLessThanOrEqual(35);
    expect(s).toBeGreaterThanOrEqual(80);
    expect(l).toBeGreaterThanOrEqual(40);
    expect(l).toBeLessThanOrEqual(60);
    for (const lit of [true, false]) {
      const { ctx, calls } = makeFakeCtx();
      drawPumpkin(ctx, { carved, lit });
      expect(fillsByStyle(calls).filter((f) => f === BODY)).toHaveLength(5);
    }
  });

  // Requirement 12.4
  it('candle #FFE680 vs the body is at least 3:1', () => {
    expect(contrast([0xff, 0xe6, 0x80], hslToRgb(parseHsl(BODY)))).toBeGreaterThanOrEqual(3);
  });

  it('lit draw uses the night background; unlit uses velvet; both cover the whole canvas', () => {
    for (const [lit, bg] of [
      [true, NIGHT],
      [false, VELVET],
    ] as const) {
      const { ctx, calls } = makeFakeCtx(800, 800);
      drawPumpkin(ctx, { carved, lit });
      const first = calls.findIndex((c) => c.op === 'fillStyle');
      expect(calls[first].args[0]).toBe(bg);
      const rect = calls.slice(first).find((c) => c.op === 'fillRect')!;
      expect(rect.args).toEqual([0, 0, 800, 800]);
    }
  });

  it('backgrounds equal the page colours exactly: velvet #26142B unlit, night #120810 lit', () => {
    expect(hslToRgb(parseHsl(VELVET))).toEqual([0x26, 0x14, 0x2b]);
    expect(hslToRgb(parseHsl(NIGHT))).toEqual([0x12, 0x08, 0x10]);
  });

  it('every ellipse (halo, shadow, lobes) stays inside the canvas, so the halo fades out before the edge', () => {
    for (const size of [800, 400, 300]) {
      for (const lit of [true, false]) {
        const { ctx, calls } = makeFakeCtx(size, size);
        drawPumpkin(ctx, { carved, lit });
        const all = ellipses(calls);
        expect(all.length).toBe(lit ? 10 : 6);
        for (const [x, y, rx, ry] of all) {
          expect(x - rx, `left edge at ${size}px lit=${lit}`).toBeGreaterThanOrEqual(0);
          expect(x + rx, `right edge at ${size}px lit=${lit}`).toBeLessThanOrEqual(size);
          expect(y - ry, `top edge at ${size}px lit=${lit}`).toBeGreaterThanOrEqual(0);
          expect(y + ry, `bottom edge at ${size}px lit=${lit}`).toBeLessThanOrEqual(size);
        }
      }
    }
  });

  it('halo layers are concentric and grow outward past the silhouette', () => {
    const { ctx, calls } = makeFakeCtx(800, 800);
    drawPumpkin(ctx, { carved: new Set(), lit: true });
    const halo = ellipses(calls).slice(0, 4);
    const lobes = ellipses(calls).slice(5);
    const silhouetteRx = Math.max(...lobes.map(([x, , rx]) => Math.abs(x - 400) + rx));
    for (let i = 1; i < halo.length; i++) {
      expect(halo[i][2]).toBeLessThan(halo[i - 1][2]);
      expect(halo[i][3]).toBeLessThan(halo[i - 1][3]);
    }
    expect(halo.at(-1)![2]).toBeGreaterThan(silhouetteRx);
  });

  it('halo is drawn as ellipses, never as rects, and the floor shadow is opaque', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved: new Set(), lit: true });
    let current = '';
    for (const c of calls) {
      if (c.op === 'fillStyle') current = String(c.args[0]);
      if (c.op === 'fillRect') expect(isHalo(current)).toBe(false);
    }
    expect(fillsByStyle(calls).filter(isHalo).length).toBeGreaterThan(0);
    expect(fillsByStyle(calls)).toContain('hsl(290, 40%, 7%)');
  });

  it('draws background, halo, shadow, stem, lobes, ribs, then cells', () => {
    const { ctx, calls } = makeFakeCtx();
    drawPumpkin(ctx, { carved, lit: true });
    const order: string[] = [];
    let fill = '';
    for (const c of calls) {
      if (c.op === 'fillStyle') fill = String(c.args[0]);
      let tag = '';
      if (c.op === 'fillRect') tag = fill === NIGHT ? 'background' : 'cells';
      if (c.op === 'fill') tag = isHalo(fill) ? 'halo' : fill === 'hsl(290, 40%, 7%)' ? 'shadow' : fill === BODY ? 'lobes' : 'stem';
      if (c.op === 'strokeStyle') tag = String(c.args[0]) === 'hsl(25, 91%, 34%)' ? 'ribs' : 'stem';
      if (tag && order.at(-1) !== tag) order.push(tag);
    }
    expect(order).toEqual(['background', 'halo', 'shadow', 'stem', 'lobes', 'ribs', 'cells']);
  });

  it('lobes stay inside the canvas and leave room for the stem above the grid', () => {
    const { ctx, calls } = makeFakeCtx(800, 800);
    drawPumpkin(ctx, { carved: new Set(), lit: false });
    let fill = '';
    const lobes: number[][] = [];
    for (const c of calls) {
      if (c.op === 'fillStyle') fill = String(c.args[0]);
      if (c.op === 'ellipse' && fill === BODY) lobes.push(c.args as number[]);
    }
    expect(lobes).toHaveLength(5);
    for (const [x, y, rx, ry] of lobes) {
      expect(x - rx).toBeGreaterThanOrEqual(0);
      expect(x + rx).toBeLessThanOrEqual(800);
      expect(y - ry).toBeGreaterThan(40);
    }
  });
});
