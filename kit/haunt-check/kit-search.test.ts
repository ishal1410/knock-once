import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { stateKey, findTraps } from './kit-search.ts';
import type { KitEdge } from './kit-search.ts';

describe('kit-search', () => {
  // Feature: haunt-check, Property 3: State key identifies kit states
  it('Property 3: stateKey ignores action order and equals iff screen and id sets match', () => {
    // **Validates: Requirements 3.2**
    const ids = fc.array(fc.stringMatching(/^[a-z0-9-]{1,6}$/), { maxLength: 6 });
    const screen = fc.option(fc.stringMatching(/^[a-z]{1,5}$/), { nil: undefined });
    fc.assert(
      fc.property(screen, ids, ids, screen, (s1, a, b, s2) => {
        const shuffled = a.slice().reverse();
        expect(stateKey({ screen: s1, actionIds: shuffled })).toBe(stateKey({ screen: s1, actionIds: a }));
        const sameMulti = s1 === s2 && JSON.stringify(a.slice().sort()) === JSON.stringify(b.slice().sort());
        const eq = stateKey({ screen: s1, actionIds: a }) === stateKey({ screen: s2, actionIds: b });
        expect(eq).toBe(sameMulti);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: haunt-check, Property 5: Trap detection matches backward reachability
  it('Property 5: findTraps returns reachable keys that cannot return to start', () => {
    // **Validates: Requirements 6.1, 6.2, 9.2**
    const key = fc.integer({ min: 0, max: 5 }).map((n) => `k${n}`);
    const edge = fc
      .tuple(key, key, fc.array(fc.stringMatching(/^[a-z]{1,4}$/), { maxLength: 3 }))
      .map(([from, to, p]): KitEdge => ({
        from,
        to,
        selector: `[data-scan-action="${to}"]`,
        path: p.map((s) => ({ selector: s, key: ' ' })),
      }));
    fc.assert(
      fc.property(fc.array(edge, { maxLength: 12 }), (edges) => {
        const start = 'k0';
        const reach = (adj: Map<string, string[]>, from: string) => {
          const seen = new Set([from]);
          const st = [from];
          while (st.length) for (const n of adj.get(st.pop()!) ?? []) if (!seen.has(n)) (seen.add(n), st.push(n));
          return seen;
        };
        const fwd = new Map<string, string[]>();
        const bwd = new Map<string, string[]>();
        for (const e of edges) {
          fwd.set(e.from, [...(fwd.get(e.from) ?? []), e.to]);
          bwd.set(e.to, [...(bwd.get(e.to) ?? []), e.from]);
        }
        const reachable = reach(fwd, start);
        const back = reach(bwd, start);
        const expected = [...reachable].filter((k) => !back.has(k));

        const traps = findTraps(edges, start);
        expect(traps.length).toBe(expected.length);
        const selectors = traps.map((t) => t.selector).sort();
        expect(selectors).toEqual(expected.map((k) => `[data-scan-action="${k}"]`).sort());
        for (const t of traps) {
          const first = edges.find((e) => t.selector === e.selector && reachable.has(e.from));
          expect(first).toBeDefined();
        }
      }),
      { numRuns: 100 },
    );
  });
});
