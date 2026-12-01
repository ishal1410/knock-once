import { describe, expect, it } from 'vitest';
import { drawPumpkin } from './render.ts';
import type { DrawTarget } from './render.ts';

type Call = { op: string; args: unknown[] };

/** Fake 2D context that records every call and fillStyle write, and counts reads of fillStyle. */
function makeFakeCtx(width = 400, height = 400) {
  const calls: Call[] = [];
  let style = '';
  let styleReads = 0;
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
    fillRect: (...args: number[]) => void calls.push({ op: 'fillRect', args }),
    clearRect: (...args: number[]) => void calls.push({ op: 'clearRect', args }),
    save: () => void calls.push({ op: 'save', args: [] }),
    restore: () => void calls.push({ op: 'restore', args: [] }),
  };
  return { ctx: ctx as unknown as DrawTarget, calls, reads: () => styleReads };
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
