import { describe, expect, it } from 'vitest';
import { activeId, initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanNode } from './scan-engine.ts';

const nodes: ScanNode[] = [
  { id: 'r0', children: [{ id: 'a' }, { id: 'b' }] },
  { id: 'r1', children: [{ id: 'c' }] },
];
const cfg: ScanConfig = { mode: 'row-column', dwellMs: 1000, refractoryMs: 300 };

function returnedToRow() {
  let s = initScan(0);
  s = reduce(nodes, cfg, s, { type: 'press', now: 100 }).state; // enter r0
  s = reduce(nodes, cfg, s, { type: 'tick', now: 1100 }).state; // b
  s = reduce(nodes, cfg, s, { type: 'tick', now: 2100 }).state; // back to r0
  return s;
}

describe('press right after automatic row return (Requirement 7.4)', () => {
  it('ignores a press within refractoryMs after the return', () => {
    const s = returnedToRow();
    expect(activeId(nodes, s)).toBe('r0');
    const r = reduce(nodes, cfg, s, { type: 'press', now: 2150 });
    expect(r.selected).toBeNull();
    expect(r.state).toEqual(s);
    expect(activeId(nodes, r.state)).toBe('r0');
    expect(r.state.path).toEqual([0]);
  });

  it('accepts a press once refractoryMs has passed since the return', () => {
    const s = returnedToRow();
    const r = reduce(nodes, cfg, s, { type: 'press', now: 2400 });
    expect(r.state.path).toEqual([0, 0]);
  });

  it('keeps the returned row long enough to be pressable when dwell <= refractory', () => {
    const c: ScanConfig = { mode: 'row-column', dwellMs: 100, refractoryMs: 300 };
    let s = initScan(0);
    s = reduce(nodes, c, s, { type: 'press', now: 0 }).state;
    s = reduce(nodes, c, s, { type: 'tick', now: 301 }).state; // b
    s = reduce(nodes, c, s, { type: 'tick', now: 602 }).state; // back to r0
    expect(s.path).toEqual([0]);
    s = reduce(nodes, c, s, { type: 'tick', now: 902 }).state; // still inside window
    expect(s.path).toEqual([0]);
    expect(reduce(nodes, c, s, { type: 'press', now: 903 }).state.path).toEqual([0, 0]);
  });
});
