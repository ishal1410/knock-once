import { describe, expect, it } from 'vitest';
import { activeId, initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanNode } from './scan-engine.ts';

const nodes: ScanNode[] = [
  { id: 'r0', children: [{ id: 'a' }, { id: 'b' }] },
  { id: 'r1', children: [{ id: 'c' }] },
];
const cfg: ScanConfig = { mode: 'row-column', dwellMs: 1000, refractoryMs: 300 };

// Press at 100 enters r0. Item a, set by the press, stays for refractory + dwell
// (until 1400, Requirement 2.3); b stays one dwell (until 2400); then the scan returns to r0.
const RETURN_AT = 2400;

function returnedToRow() {
  let s = initScan(0);
  s = reduce(nodes, cfg, s, { type: 'press', now: 100 }).state; // enter r0
  s = reduce(nodes, cfg, s, { type: 'tick', now: 1400 }).state; // b
  s = reduce(nodes, cfg, s, { type: 'tick', now: RETURN_AT }).state; // back to r0
  return s;
}

describe('press right after automatic row return (Requirement 7.4)', () => {
  it('ignores a press within refractoryMs after the return', () => {
    const s = returnedToRow();
    expect(activeId(nodes, s)).toBe('r0');
    const r = reduce(nodes, cfg, s, { type: 'press', now: RETURN_AT + 50 });
    expect(r.selected).toBeNull();
    expect(r.state).toEqual(s);
    expect(activeId(nodes, r.state)).toBe('r0');
    expect(r.state.path).toEqual([0]);
  });

  it('accepts a press once refractoryMs has passed since the return', () => {
    const s = returnedToRow();
    const r = reduce(nodes, cfg, s, { type: 'press', now: RETURN_AT + 300 });
    expect(r.state.path).toEqual([0, 0]);
  });

  it('keeps the returned row for refractory + dwell, so it stays pressable when dwell <= refractory', () => {
    const c: ScanConfig = { mode: 'row-column', dwellMs: 100, refractoryMs: 300 };
    let s = initScan(0);
    s = reduce(nodes, c, s, { type: 'press', now: 0 }).state; // a, held until 400
    s = reduce(nodes, c, s, { type: 'tick', now: 400 }).state; // b
    s = reduce(nodes, c, s, { type: 'tick', now: 500 }).state; // back to r0, held until 900
    expect(s.path).toEqual([0]);
    s = reduce(nodes, c, s, { type: 'tick', now: 899 }).state;
    expect(s.path).toEqual([0]);
    expect(reduce(nodes, c, s, { type: 'press', now: 899 }).state.path).toEqual([0, 0]);
  });
});
