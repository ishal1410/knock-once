import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { activeId, initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanEvent, ScanNode, ScanState } from './scan-engine.ts';

// ---------------------------------------------------------------------------
// Generators (Requirements 1.1, 2.1, 3.1)
// ---------------------------------------------------------------------------

const MAX_NOW = 10_000_000;

/** Flat list of 1..8 leaf nodes with unique ids (linear mode). */
export const flatNodes: fc.Arbitrary<ScanNode[]> = fc
  .integer({ min: 1, max: 8 })
  .map((n) => Array.from({ length: n }, (_, i) => ({ id: `n${i}` })));

/**
 * Row trees of depth 2: 1..5 rows, each with 1..5 items. Ids are unique across
 * the whole tree by construction (`r<row>` and `r<row>i<item>`).
 */
export const rowTree: fc.Arbitrary<ScanNode[]> = fc
  .array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 5 })
  .map((counts) =>
    counts.map((count, r) => ({
      id: `r${r}`,
      children: Array.from({ length: count }, (_, i) => ({ id: `r${r}i${i}` })),
    })),
  );

/**
 * Smallest time after lastStepAt at which a tick advances. A highlight set by
 * an accepted press stays for refractoryMs + dwellMs (Requirements 2.3, 5.1).
 */
const holdMs = (cfg: ScanConfig, s: ScanState): number =>
  s.lastStepAt === s.lastPressAt ? cfg.refractoryMs + cfg.dwellMs : cfg.dwellMs;
/** Either kind of node list. */
export const scanNode: fc.Arbitrary<ScanNode[]> = fc.oneof(flatNodes, rowTree);

/** Node list matching a mode. */
export const nodesFor = (mode: ScanConfig['mode']): fc.Arbitrary<ScanNode[]> =>
  mode === 'linear' ? flatNodes : rowTree;

export const scanConfig: fc.Arbitrary<ScanConfig> = fc.record({
  mode: fc.constantFrom<ScanConfig['mode']>('linear', 'row-column'),
  dwellMs: fc.integer({ min: 0, max: 5000 }),
  refractoryMs: fc.integer({ min: 0, max: 2000 }),
});

/** A config together with a node list of the matching shape. */
export const configAndNodes: fc.Arbitrary<{ cfg: ScanConfig; nodes: ScanNode[] }> = scanConfig.chain(
  (cfg) => nodesFor(cfg.mode).map((nodes) => ({ cfg, nodes })),
);

/**
 * Event timestamp generator: mixes values near a boundary (anchor + threshold,
 * with small offsets) and uniform values in [0, MAX_NOW].
 */
const nowNear = (anchor: number, threshold: number): fc.Arbitrary<number> => {
  const base = Number.isFinite(anchor) ? anchor : 0;
  return fc.oneof(
    fc
      .constantFrom(-1, 0, 1)
      .map((d) => Math.min(MAX_NOW, Math.max(0, base + threshold + d))),
    fc.integer({ min: 0, max: MAX_NOW }),
  );
};

export const pressEvent = (anchor = 0, threshold = 0): fc.Arbitrary<ScanEvent> =>
  nowNear(anchor, threshold).map((now) => ({ type: 'press' as const, now }));

export const tickEvent = (anchor = 0, threshold = 0): fc.Arbitrary<ScanEvent> =>
  nowNear(anchor, threshold).map((now) => ({ type: 'tick' as const, now }));

/**
 * Generator for a single event positioned relative to a state: ticks near
 * lastStepAt + dwellMs, presses near lastPressAt + refractoryMs.
 */
export const eventAfter = (cfg: ScanConfig, s: ScanState): fc.Arbitrary<ScanEvent> =>
  fc.oneof(tickEvent(s.lastStepAt, cfg.dwellMs), pressEvent(s.lastPressAt, cfg.refractoryMs));

export type Reachable = {
  nodes: ScanNode[];
  cfg: ScanConfig;
  state: ScanState;
  events: ScanEvent[];
};

/**
 * Reachable state by construction: start at initScan(now0) and fold a generated
 * event sequence through `reduce`. Each event is generated relative to the
 * running state and clock so near-boundary cases occur often. Returns the final
 * state together with the events that produced it.
 */
export const reachableState: fc.Arbitrary<Reachable> = configAndNodes.chain(({ cfg, nodes }) =>
  fc
    .tuple(fc.integer({ min: 0, max: 1000 }), fc.integer({ min: 0, max: 30 }))
    .chain(([now0, length]) => {
      // Build the sequence one event at a time so each depends on the prior state.
      const step = (
        acc: fc.Arbitrary<{ state: ScanState; events: ScanEvent[] }>,
      ): fc.Arbitrary<{ state: ScanState; events: ScanEvent[] }> =>
        acc.chain(({ state, events }) =>
          eventAfter(cfg, state).map((e) => ({
            state: reduce(nodes, cfg, state, e).state,
            events: [...events, e],
          })),
        );
      let acc: fc.Arbitrary<{ state: ScanState; events: ScanEvent[] }> = fc.constant({
        state: initScan(now0),
        events: [],
      });
      for (let i = 0; i < length; i++) acc = step(acc);
      return acc.map(({ state, events }) => ({ nodes, cfg, state, events }));
    }),
);

// ---------------------------------------------------------------------------
// Generator sanity checks
// ---------------------------------------------------------------------------

describe('scan-engine generators', () => {
  it('produce unique ids, valid configs and reachable states', () => {
    fc.assert(
      fc.property(reachableState, ({ nodes, cfg, state, events }) => {
        const ids: string[] = [];
        for (const n of nodes) {
          ids.push(n.id);
          for (const c of n.children ?? []) ids.push(c.id);
        }
        expect(new Set(ids).size).toBe(ids.length);
        expect(cfg.dwellMs).toBeGreaterThanOrEqual(0);
        expect(cfg.refractoryMs).toBeLessThanOrEqual(2000);
        expect(events.every((e) => e.now >= 0 && e.now <= MAX_NOW)).toBe(true);
        expect(activeId(nodes, state)).not.toBe('');
      }),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe('scan-engine properties', () => {
  // Feature: scan-kit, Property 1: One accepted press selects in linear mode
  it('Property 1: one accepted press selects in linear mode. Validates: Requirements 1.1, 1.3', () => {
    const linearReachable = reachableState.filter((r) => r.cfg.mode === 'linear');
    const acceptedOffset = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(linearReachable, acceptedOffset, ({ nodes, cfg, state }, offset) => {
        // A press at or after the refractory boundary (any time if none accepted yet).
        const boundary = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs
          : 0;
        const now = boundary + offset;
        const expected = activeId(nodes, state);
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).toBe(expected);
        expect(result.state.lastPressAt).toBe(now);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (row-column)', () => {
  // Feature: scan-kit, Property 2: Two accepted presses select in row-column mode
  it('Property 2: two accepted presses select in row-column mode. Validates: Requirements 1.2', () => {
    const rowColumnCfg = fc.record({
      mode: fc.constant<ScanConfig['mode']>('row-column'),
      dwellMs: fc.integer({ min: 0, max: 5000 }),
      refractoryMs: fc.integer({ min: 0, max: 2000 }),
    });
    fc.assert(
      fc.property(
        rowTree,
        rowColumnCfg,
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 5000 }),
        fc.integer({ min: 0, max: 5000 }),
        (nodes, cfg, now0, offset1, offset2) => {
          // Start with the first row highlighted.
          const start = initScan(now0);
          expect(activeId(nodes, start)).toBe(nodes[0].id);

          // First press (any time, none accepted yet) enters the row.
          const t1 = now0 + offset1;
          const first = reduce(nodes, cfg, start, { type: 'press', now: t1 });
          expect(first.selected).toBeNull();
          expect(activeId(nodes, first.state)).toBe(nodes[0].children![0].id);

          // Second press at or after the refractory boundary selects the first item.
          const t2 = t1 + cfg.refractoryMs + offset2;
          const second = reduce(nodes, cfg, first.state, { type: 'press', now: t2 });
          expect(second.selected).toBe(nodes[0].children![0].id);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (row entry)', () => {
  // Feature: scan-kit, Property 3: Accepted press on a row enters it
  it('Property 3: accepted press on a row enters it. Validates: Requirements 1.4', () => {
    const rowHighlighted = reachableState.filter(
      (r) => r.cfg.mode === 'row-column' && r.state.path.length === 1,
    );
    const acceptedOffset = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(rowHighlighted, acceptedOffset, ({ nodes, cfg, state }, offset) => {
        const boundary = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs
          : 0;
        const now = boundary + offset;
        const row = nodes[state.path[0]];
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).toBeNull();
        expect(result.state.path).toEqual([state.path[0], 0]);
        expect(activeId(nodes, result.state)).toBe(row.children![0].id);
        expect(result.state.step).toBe(state.step + 1);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (item selection)', () => {
  // Feature: scan-kit, Property 4: Accepted press on an item selects it
  it('Property 4: accepted press on an item selects it. Validates: Requirements 1.5', () => {
    const itemHighlighted = reachableState.filter(
      (r) => r.cfg.mode === 'row-column' && r.state.path.length === 2,
    );
    const acceptedOffset = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(itemHighlighted, acceptedOffset, ({ nodes, cfg, state }, offset) => {
        const boundary = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs
          : 0;
        const now = boundary + offset;
        const item = nodes[state.path[0]].children![state.path[1]];
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).toBe(item.id);
        expect(result.selected).toBe(activeId(nodes, state));
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (refractory)', () => {
  // Feature: scan-kit, Property 5: Refractory press is a no-op
  it('Property 5: refractory press is a no-op. Validates: Requirements 1.6, 3.1, 4.4, 6.3, 7.4', () => {
    // Needs a prior accepted press (finite lastPressAt) and a non-zero window.
    const withPriorPress = reachableState.filter(
      (r) => Number.isFinite(r.state.lastPressAt) && r.cfg.refractoryMs > 0,
    );
    fc.assert(
      fc.property(withPriorPress, fc.nat(), ({ nodes, cfg, state }, raw) => {
        // now - lastPressAt is in [0, refractoryMs - 1], strictly inside the window.
        const now = state.lastPressAt + (raw % cfg.refractoryMs);
        const before = structuredClone(state);
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).toBeNull();
        expect(result.state).toEqual(before);
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (dwell)', () => {
  // Feature: scan-kit, Property 6: Dwell suppresses repeated ticks
  it('Property 6: dwell suppresses repeated ticks. Validates: Requirements 1.7, 2.1', () => {
    const withDwell = reachableState.filter((r) => r.cfg.dwellMs > 0);
    fc.assert(
      fc.property(
        withDwell,
        fc.array(fc.nat(), { minLength: 1, maxLength: 10 }),
        ({ nodes, cfg, state }, raws) => {
          // Every tick has now - lastStepAt in [0, dwellMs - 1], strictly inside the dwell.
          const before = structuredClone(state);
          let current = state;
          for (const raw of raws) {
            const now = state.lastStepAt + (raw % cfg.dwellMs);
            const result = reduce(nodes, cfg, current, { type: 'tick', now });
            expect(result.selected).toBeNull();
            current = result.state;
            expect(current.path).toEqual(before.path);
            expect(current.lastStepAt).toBe(before.lastStepAt);
            expect(current.step).toBe(before.step);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (tick advance)', () => {
  // Feature: scan-kit, Property 7: Dwell-elapsed tick advances exactly one step
  it('Property 7: dwell-elapsed tick advances exactly one step. Validates: Requirements 2.2', () => {
    // A single-node scan order maps back onto itself, so the highlight cannot
    // change there (Requirement 8.2 keeps `step` unchanged); exclude that case.
    const hasMovableOrder = reachableState.filter(({ nodes, cfg, state }) => {
      if (cfg.mode === 'linear' || state.path.length === 1) return nodes.length >= 2;
      return true;
    });
    const elapsed = fc.oneof(fc.constant(0), fc.constant(1), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(hasMovableOrder, elapsed, ({ nodes, cfg, state }, extra) => {
        const now = state.lastStepAt + holdMs(cfg, state) + extra;
        const before = structuredClone(state);

        // Independent computation of the next node in scan order.
        let expectedPath: number[];
        if (cfg.mode === 'row-column' && state.path.length === 2) {
          const items = nodes[state.path[0]].children!;
          expectedPath =
            state.path[1] + 1 < items.length ? [state.path[0], state.path[1] + 1] : [state.path[0]];
        } else {
          expectedPath = [(state.path[0] + 1) % nodes.length];
        }
        const expectedNode =
          expectedPath.length === 2
            ? nodes[expectedPath[0]].children![expectedPath[1]]
            : nodes[expectedPath[0]];

        const result = reduce(nodes, cfg, state, { type: 'tick', now });
        expect(result.selected).toBeNull();
        expect(result.state.path).toEqual(expectedPath);
        expect(activeId(nodes, result.state)).toBe(expectedNode.id);
        expect(result.state.lastStepAt).toBe(now);
        expect(result.state.step).toBe(before.step + 1);
        // Returning from a row opens a refractory window at the return (Requirement 7.4).
        const returned = state.path.length === 2 && expectedPath.length === 1;
        expect(result.state.lastPressAt).toBe(returned ? now : before.lastPressAt);
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (refractory boundary)', () => {
  // Feature: scan-kit, Property 8: Refractory boundary accepts
  it('Property 8: refractory boundary accepts. Validates: Requirements 3.2, 3.3', () => {
    // Offset 0 hits the exact boundary; others land strictly after it.
    const offsetArb = fc.oneof(fc.constant(0), fc.constant(1), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(reachableState, offsetArb, fc.integer({ min: 0, max: 5000 }), ({ nodes, cfg, state }, offset, anyNow) => {
        // With no prior accepted press (lastPressAt = -Infinity) any finite time is accepted;
        // otherwise the press sits at or after lastPressAt + refractoryMs.
        const now = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs + offset
          : anyNow;
        const before = structuredClone(state);
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.state.lastPressAt).toBe(now);
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (zero refractory)', () => {
  // Feature: scan-kit, Property 9: Zero refractory accepts every press
  it('Property 9: zero refractory accepts every press. Validates: Requirements 3.4', () => {
    // Same reachable states, with the refractory window forced to 0.
    const zeroRefractory = reachableState.map((r) => ({
      ...r,
      cfg: { ...r.cfg, refractoryMs: 0 },
    }));
    // Elapsed time since the last accepted press: 0 (same instant), 1, or arbitrary.
    const elapsedArb = fc.oneof(fc.constant(0), fc.constant(1), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(zeroRefractory, elapsedArb, ({ nodes, cfg, state }, elapsed) => {
        const now = Number.isFinite(state.lastPressAt) ? state.lastPressAt + elapsed : elapsed;
        const before = structuredClone(state);
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        // Accepted: lastPressAt moves to now, even at zero elapsed time.
        expect(result.state.lastPressAt).toBe(now);
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (real node)', () => {
  // Feature: scan-kit, Property 10: Highlight is always on a real node
  it('Property 10: highlight is always on a real node. Validates: Requirements 4.1', () => {
    const eventSpec = fc.record({
      type: fc.constantFrom<ScanEvent['type']>('tick', 'press'),
      // Small and large gaps so dwell/refractory boundaries are crossed and missed.
      delta: fc.oneof(fc.integer({ min: 0, max: 50 }), fc.integer({ min: 0, max: 6000 })),
    });
    fc.assert(
      fc.property(
        configAndNodes,
        fc.integer({ min: 0, max: 1000 }),
        fc.array(eventSpec, { maxLength: 60 }),
        ({ cfg, nodes }, now0, specs) => {
          let state = initScan(now0);
          let now = now0;
          const check = () => {
            const row = nodes[state.path[0]];
            expect(row).toBeDefined();
            expect(state.path.length).toBeGreaterThanOrEqual(1);
            expect(state.path.length).toBeLessThanOrEqual(2);
            const node = state.path.length === 2 ? row.children?.[state.path[1]] : row;
            expect(node).toBeDefined();
            expect(activeId(nodes, state)).toBe(node!.id);
          };
          check();
          for (const spec of specs) {
            now += spec.delta;
            state = reduce(nodes, cfg, state, { type: spec.type, now }).state;
            check();
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (row-column resume)', () => {
  // Feature: scan-kit, Property 11: Row-column selection resumes at the first row
  it('Property 11: row-column selection resumes at the first row. Validates: Requirements 4.2', () => {
    const itemHighlighted = reachableState.filter(
      (r) => r.cfg.mode === 'row-column' && r.state.path.length === 2,
    );
    const acceptedOffset = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(itemHighlighted, acceptedOffset, ({ nodes, cfg, state }, offset) => {
        const boundary = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs
          : 0;
        const now = boundary + offset;
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).not.toBeNull();
        expect(result.state.path).toEqual([0]);
        expect(activeId(nodes, result.state)).toBe(nodes[0].id);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (linear resume)', () => {
  // Feature: scan-kit, Property 12: Linear selection resumes at the first node
  it('Property 12: linear selection resumes at the first node. Validates: Requirements 4.3', () => {
    const linearReachable = reachableState.filter((r) => r.cfg.mode === 'linear');
    const acceptedOffset = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(linearReachable, acceptedOffset, ({ nodes, cfg, state }, offset) => {
        const boundary = Number.isFinite(state.lastPressAt)
          ? state.lastPressAt + cfg.refractoryMs
          : 0;
        const now = boundary + offset;
        const result = reduce(nodes, cfg, state, { type: 'press', now });
        expect(result.selected).not.toBeNull();
        expect(result.state.path).toEqual([0]);
        expect(activeId(nodes, result.state)).toBe(nodes[0].id);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (missed dwell in row)', () => {
  // Feature: scan-kit, Property 13: Row-entry survives a missed dwell
  it('Property 13: row-entry survives a missed dwell. Validates: Requirements 5.2', () => {
    const notLastItem = reachableState.filter(
      ({ nodes, cfg, state }) =>
        cfg.mode === 'row-column' &&
        state.path.length === 2 &&
        state.path[1] + 1 < nodes[state.path[0]].children!.length,
    );
    const elapsed = fc.oneof(fc.constant(0), fc.constant(1), fc.integer({ min: 0, max: 5000 }));
    fc.assert(
      fc.property(notLastItem, elapsed, ({ nodes, cfg, state }, extra) => {
        const now = state.lastStepAt + holdMs(cfg, state) + extra;
        const result = reduce(nodes, cfg, state, { type: 'tick', now });
        expect(result.selected).toBeNull();
        expect(result.state.path).toEqual([state.path[0], state.path[1] + 1]);
        expect(result.state.path.length).toBe(2);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (missed press cycle)', () => {
  // Feature: scan-kit, Property 14: Missed presses return to the same node within one cycle
  it('Property 14: missed presses return to the same node within one cycle. Validates: Requirements 5.3', () => {
    // Top-level scan order: every linear state, and row-column states with a row highlighted.
    // (Inside an entered row the cycle ends on the row, per Property 15, not on the start item.)
    const topLevel = reachableState.filter((r) => r.state.path.length === 1);
    const gap = fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 500 }));
    fc.assert(
      fc.property(topLevel, gap, fc.integer({ min: 1, max: 3 }), ({ nodes, cfg, state }, extra, cycles) => {
        const startId = activeId(nodes, state);
        const n = nodes.length;
        let current = state;
        let now = state.lastStepAt;
        for (let i = 1; i <= n * cycles; i++) {
          now += holdMs(cfg, current) + extra;
          const result = reduce(nodes, cfg, current, { type: 'tick', now });
          expect(result.selected).toBeNull();
          current = result.state;
          // Only the start node is revisited before a full cycle completes (n ticks).
          if (i < n) expect(activeId(nodes, current)).not.toBe(startId);
        }
        expect(activeId(nodes, current)).toBe(startId);
        expect(current.path).toEqual(state.path);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (full item cycle)', () => {
  // Feature: scan-kit, Property 15: A full item cycle without a press returns to row scanning
  it('Property 15: a full item cycle without a press returns to row scanning. Validates: Requirements 7.1, 7.2, 7.3', () => {
    const rowColumnCfg = fc.record({
      mode: fc.constant<ScanConfig['mode']>('row-column'),
      dwellMs: fc.integer({ min: 0, max: 5000 }),
      refractoryMs: fc.integer({ min: 0, max: 2000 }),
    });
    fc.assert(
      fc.property(
        rowTree,
        rowColumnCfg,
        fc.nat(),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.array(fc.integer({ min: 0, max: 500 }), { minLength: 5, maxLength: 5 }),
        (nodes, cfg, rawRow, enteredAt, step0, extras) => {
          const r = rawRow % nodes.length;
          const k = nodes[r].children!.length;
          // A row just entered: first item highlighted, dwell starts at entry.
          const start: ScanState = {
            path: [r, 0],
            lastStepAt: enteredAt,
            lastPressAt: enteredAt,
            step: step0,
          };
          let current = start;
          let now = enteredAt;
          for (let i = 1; i <= k; i++) {
            now += holdMs(cfg, current) + extras[i % extras.length];
            const prev = current;
            const result = reduce(nodes, cfg, current, { type: 'tick', now });
            expect(result.selected).toBeNull();
            current = result.state;
            if (i < k) {
              // Still inside the row, on the next item.
              expect(current.path).toEqual([r, i]);
            } else {
              // Cycle complete: back on the entered row, dwell restarted now.
              expect(current.path).toEqual([r]);
              expect(activeId(nodes, current)).toBe(nodes[r].id);
              expect(current.lastStepAt).toBe(now);
              expect(current.step).toBe(prev.step + 1);
            }
          }
          expect(current.step).toBe(start.step + k);

          // Refractory still applies right after the return (Requirement 7.4).
          if (cfg.refractoryMs > 0) {
            const pressNow = current.lastPressAt + cfg.refractoryMs - 1;
            const ignored = reduce(nodes, cfg, current, { type: 'press', now: pressNow });
            expect(ignored.selected).toBeNull();
            expect(ignored.state).toEqual(current);
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (step counter)', () => {
  // Feature: scan-kit, Property 16: Step increments if and only if the highlight changes
  it('Property 16: step increments if and only if the highlight changes. Validates: Requirements 8.1, 8.2', () => {
    const withEvent = reachableState.chain((r) =>
      eventAfter(r.cfg, r.state).map((event) => ({ ...r, event })),
    );
    fc.assert(
      fc.property(withEvent, ({ nodes, cfg, state, event }) => {
        const before = structuredClone(state);
        const result = reduce(nodes, cfg, state, event);
        const changed = activeId(nodes, result.state) !== activeId(nodes, before);
        expect(result.state.step).toBe(changed ? before.step + 1 : before.step);
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (initScan)', () => {
  // Feature: scan-kit, Property 17: initScan starts at step zero
  it('Property 17: initScan starts at step zero. Validates: Requirements 8.3', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer({ min: 0, max: 10_000_000 }),
          fc.double({ min: -1e9, max: 1e9, noNaN: true }),
        ),
        (now) => {
          const s = initScan(now);
          expect(s.step).toBe(0);
          expect(s.lastStepAt).toBe(now);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('scan-engine properties (empty nodes)', () => {
  // Feature: scan-kit, Property 18: Empty node list never changes step
  it('Property 18: empty node list never changes step. Validates: Requirements 8.4', () => {
    const withEvent = reachableState.chain((r) =>
      eventAfter(r.cfg, r.state).map((event) => ({ ...r, event })),
    );
    fc.assert(
      fc.property(withEvent, ({ cfg, state, event }) => {
        const before = structuredClone(state);
        const result = reduce([], cfg, state, event);
        expect(result.state.step).toBe(before.step);
        expect(result.selected).toBeNull();
        expect(state).toEqual(before);
      }),
      { numRuns: 100 },
    );
  });
});

// ---------------------------------------------------------------------------
// Unit tests (Requirements 1.1, 1.2, 8.3, 8.4)
// ---------------------------------------------------------------------------

describe('scan-engine unit tests', () => {
  const dwellMs = 100;
  const refractoryMs = 50;

  it('initScan(0) returns the documented initial state', () => {
    expect(initScan(0)).toEqual({
      path: [0],
      lastStepAt: 0,
      lastPressAt: -Infinity,
      step: 0,
    });
  });

  it('linear mode: one tick moves on, one press selects and resumes at the first node', () => {
    const nodes: ScanNode[] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const cfg: ScanConfig = { mode: 'linear', dwellMs, refractoryMs };
    let s = initScan(0);
    expect(activeId(nodes, s)).toBe('a');

    // Before dwell elapses nothing moves.
    let r = reduce(nodes, cfg, s, { type: 'tick', now: 99 });
    expect(r.state).toEqual(s);

    r = reduce(nodes, cfg, s, { type: 'tick', now: 100 });
    s = r.state;
    expect(r.selected).toBeNull();
    expect(activeId(nodes, s)).toBe('b');
    expect(s.step).toBe(1);

    r = reduce(nodes, cfg, s, { type: 'press', now: 150 });
    s = r.state;
    expect(r.selected).toBe('b');
    expect(activeId(nodes, s)).toBe('a');
    expect(s.step).toBe(2);
    expect(s.lastPressAt).toBe(150);

    // A press inside the refractory window is ignored.
    r = reduce(nodes, cfg, s, { type: 'press', now: 190 });
    expect(r.state).toEqual(s);
    expect(r.selected).toBeNull();
  });

  it('row-column mode: walks two rows of three items, enters, cycles back and selects', () => {
    const nodes: ScanNode[] = [
      { id: 'r0', children: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
      { id: 'r1', children: [{ id: 'd' }, { id: 'e' }, { id: 'f' }] },
    ];
    const cfg: ScanConfig = { mode: 'row-column', dwellMs, refractoryMs };
    let s = initScan(0);
    const step = (type: ScanEvent['type'], now: number): string | null => {
      const r = reduce(nodes, cfg, s, { type, now });
      s = r.state;
      return r.selected;
    };

    expect(activeId(nodes, s)).toBe('r0');
    expect(step('tick', 100)).toBeNull();
    expect(activeId(nodes, s)).toBe('r1');
    expect(step('tick', 200)).toBeNull();
    expect(activeId(nodes, s)).toBe('r0');
    expect(s.step).toBe(2);

    // First press enters the row.
    expect(step('press', 300)).toBeNull();
    expect(s.path).toEqual([0, 0]);
    expect(activeId(nodes, s)).toBe('a');
    expect(s.step).toBe(3);

    // A press-set highlight stays for refractoryMs + dwellMs (Requirement 2.3).
    expect(step('tick', 449)).toBeNull();
    expect(activeId(nodes, s)).toBe('a');
    expect(step('tick', 450)).toBeNull();
    expect(activeId(nodes, s)).toBe('b');
    expect(step('tick', 550)).toBeNull();
    expect(activeId(nodes, s)).toBe('c');

    // A full item cycle without a press returns to the row.
    expect(step('tick', 650)).toBeNull();
    expect(s.path).toEqual([0]);
    expect(activeId(nodes, s)).toBe('r0');
    expect(s.step).toBe(6);

    // Enter again, then select the first item with the second press.
    expect(step('press', 700)).toBeNull();
    expect(activeId(nodes, s)).toBe('a');
    expect(step('press', 800)).toBe('a');
    expect(s.path).toEqual([0]);
    expect(activeId(nodes, s)).toBe('r0');
    expect(s.step).toBe(8);
  });

  it.each(['linear', 'row-column'] as const)(
    'empty nodes (%s): tick and press leave the state unchanged',
    (mode) => {
      const cfg: ScanConfig = { mode, dwellMs, refractoryMs };
      const s = initScan(0);
      expect(activeId([], s)).toBe('');
      for (const type of ['tick', 'press'] as const) {
        const r = reduce([], cfg, s, { type, now: 10_000 });
        expect(r.state).toEqual(initScan(0));
        expect(r.state.step).toBe(0);
        expect(r.selected).toBeNull();
      }
    },
  );
});
