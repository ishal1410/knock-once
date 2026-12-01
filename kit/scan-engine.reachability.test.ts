import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { activeId, initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanNode, ScanState } from './scan-engine.ts';

const cfgRC = (dwellMs: number, refractoryMs: number): ScanConfig => ({
  mode: 'row-column',
  dwellMs,
  refractoryMs,
});

/** Presses whenever `wantedIds` is highlighted, ticking every ms. Returns the first selection. */
function seek(
  nodes: ScanNode[],
  cfg: ScanConfig,
  wantedIds: Set<string>,
  target: string,
  limitMs: number,
): string | null {
  let s: ScanState = initScan(0);
  for (let now = 0; now <= limitMs; now++) {
    // Tick first: the worst case, since the highlight may move away at this instant.
    s = reduce(nodes, cfg, s, { type: 'tick', now }).state;
    if (wantedIds.has(activeId(nodes, s))) {
      const r = reduce(nodes, cfg, s, { type: 'press', now });
      s = r.state;
      if (r.selected !== null) return r.selected === target ? r.selected : null;
    }
  }
  return null;
}

describe('first item of a row is selectable when dwell <= refractory', () => {
  it('selects r0:a with dwell 300, refractory 300 within 20 s', () => {
    const nodes: ScanNode[] = [
      { id: 'r0', children: [{ id: 'a' }, { id: 'b' }] },
      { id: 'r1', children: [{ id: 'c' }] },
    ];
    expect(seek(nodes, cfgRC(300, 300), new Set(['r0', 'a']), 'a', 20_000)).toBe('a');
  });

  // Requirements 2.2, 5.1
  it('property: every leaf is selectable using only ticks and presses', () => {
    const tree = fc
      .array(fc.integer({ min: 1, max: 3 }), { minLength: 1, maxLength: 3 })
      .map((counts) =>
        counts.map((n, r) => ({
          id: `r${r}`,
          children: Array.from({ length: n }, (_, i) => ({ id: `r${r}i${i}` })),
        })),
      );
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 2000 }),
        fc.integer({ min: 0, max: 1000 }),
        tree,
        (dwellMs, refractoryMs, nodes) => {
          const cfg = cfgRC(dwellMs, refractoryMs);
          const hold = Math.max(dwellMs, refractoryMs);
          for (const row of nodes) {
            for (const leaf of row.children!) {
              const found = seek(nodes, cfg, new Set([row.id, leaf.id]), leaf.id, hold * 40);
              expect(found).toBe(leaf.id);
            }
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});
