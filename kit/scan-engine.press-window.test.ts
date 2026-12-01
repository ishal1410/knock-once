// Requirement 2.3, 5.1, 7.4: after an accepted press (or the automatic return
// from a row) the new highlight accepts a press for at least a full dwellMs.
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { activeId, initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanNode, ScanState } from './scan-engine.ts';

const rowTree: fc.Arbitrary<ScanNode[]> = fc
  .array(fc.integer({ min: 1, max: 4 }), { minLength: 1, maxLength: 4 })
  .map((counts) =>
    counts.map((n, r) => ({
      id: `r${r}`,
      children: Array.from({ length: n }, (_, i) => ({ id: `r${r}i${i}` })),
    })),
  );

const cfgArb: fc.Arbitrary<ScanConfig> = fc.record({
  mode: fc.constant<ScanConfig['mode']>('row-column'),
  dwellMs: fc.integer({ min: 50, max: 2000 }),
  refractoryMs: fc.integer({ min: 0, max: 1000 }),
});

/**
 * From state `s` at time `t0`, step 1 ms ticks with no press and count the
 * milliseconds in which a press (made right after that millisecond's tick) is
 * accepted while the highlight is still on `id` and passes `ok`.
 */
function pressWindow(
  nodes: ScanNode[],
  cfg: ScanConfig,
  s: ScanState,
  t0: number,
  id: string,
  ok: (r: { state: ScanState; selected: string | null }) => boolean,
): number {
  let count = 0;
  let cur = s;
  const end = t0 + cfg.refractoryMs + cfg.dwellMs + 50;
  for (let t = t0; t <= end; t++) {
    cur = reduce(nodes, cfg, cur, { type: 'tick', now: t }).state;
    if (activeId(nodes, cur) !== id) break;
    if (ok(reduce(nodes, cfg, cur, { type: 'press', now: t }))) count++;
  }
  return count;
}

/** Press row r at time `at` (from a fresh scan sitting on row r). */
function enterRow(nodes: ScanNode[], cfg: ScanConfig, r: number, at: number): ScanState {
  const s: ScanState = { ...initScan(at), path: [r] };
  const res = reduce(nodes, cfg, s, { type: 'press', now: at });
  expect(res.state.path).toEqual([r, 0]);
  return res.state;
}

describe('press window after a press is a full dwell (Requirement 5.1)', () => {
  it('dwell 300 / refractory 300 gives item 0 a 300 ms press window', () => {
    const nodes: ScanNode[] = [{ id: 'r0', children: [{ id: 'a' }, { id: 'b' }] }];
    const cfg: ScanConfig = { mode: 'row-column', dwellMs: 300, refractoryMs: 300 };
    const s = enterRow(nodes, cfg, 0, 0);
    expect(pressWindow(nodes, cfg, s, 0, 'a', (r) => r.selected === 'a')).toBeGreaterThanOrEqual(300);
  });

  it('property: after a row press, item 0 accepts a press for at least dwellMs', () => {
    fc.assert(
      fc.property(cfgArb, rowTree, fc.nat(), (cfg, nodes, raw) => {
        const r = raw % nodes.length;
        const first = nodes[r].children![0].id;
        const s = enterRow(nodes, cfg, r, 0);
        const n = pressWindow(nodes, cfg, s, 0, first, (res) => res.selected === first);
        expect(n).toBeGreaterThanOrEqual(cfg.dwellMs);
      }),
      { numRuns: 60 },
    );
  });

  it('property: after the automatic row return, the row accepts a press for at least dwellMs', () => {
    fc.assert(
      fc.property(cfgArb, rowTree, fc.nat(), (cfg, nodes, raw) => {
        const r = raw % nodes.length;
        let s = enterRow(nodes, cfg, r, 0);
        let t = 0;
        while (s.path.length === 2) {
          t++;
          s = reduce(nodes, cfg, s, { type: 'tick', now: t }).state;
        }
        expect(activeId(nodes, s)).toBe(nodes[r].id);
        const n = pressWindow(nodes, cfg, s, t, nodes[r].id, (res) => res.state.path.length === 2);
        expect(n).toBeGreaterThanOrEqual(cfg.dwellMs);
      }),
      { numRuns: 60 },
    );
  });
});
