import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { GRID_SIZE, cellKey, parseCellKey, EYES_STENCIL, MOUTH_STENCIL } from './grid.ts';
import {
  carveCell,
  applyStencil,
  toggleMode,
  toggleLit,
  undo,
  toSnapshot,
  initCarveState,
} from './carve.ts';
import type { CarveState } from './carve.ts';

const cellKeyArb = fc
  .tuple(
    fc.integer({ min: 0, max: GRID_SIZE - 1 }),
    fc.integer({ min: 0, max: GRID_SIZE - 1 }),
  )
  .map(([r, c]) => cellKey(r, c));

const carvedSetArb = fc
  .uniqueArray(cellKeyArb, { maxLength: 20 })
  .map((a) => new Set<string>(a));

const carveStateArb: fc.Arbitrary<CarveState> = fc.record({
  carved: carvedSetArb,
  mode: fc.constantFrom('carve' as const, 'uncarve' as const),
  lit: fc.boolean(),
  history: fc.array(carvedSetArb, { maxLength: 5 }),
});

function withCarved(state: CarveState, mode: 'carve' | 'uncarve', key: string, present: boolean): CarveState {
  const carved = new Set(state.carved);
  if (present) carved.add(key);
  else carved.delete(key);
  return { ...state, mode, carved };
}

describe('carveCell properties', () => {
  // Feature: jack, Property 1: Carving adds exactly the targeted cell
  it('Property 1: carving adds exactly the targeted cell', () => {
    // **Validates: Requirements 4.1, 4.3, 4.6**
    fc.assert(
      fc.property(carveStateArb, cellKeyArb, (base, key) => {
        const state = withCarved(base, 'carve', key, false);
        const after = carveCell(state, key);
        expect(after.carved).toEqual(new Set([...state.carved, key]));
        for (const k of state.carved) expect(after.carved.has(k)).toBe(true);
        expect(after.history.length).toBe(state.history.length + 1);
        expect(after.history[after.history.length - 1]).toEqual(state.carved);
        expect(after.mode).toBe(state.mode);
        expect(after.lit).toBe(state.lit);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 2: Uncarving removes exactly the targeted cell
  it('Property 2: uncarving removes exactly the targeted cell and never adds one', () => {
    // **Validates: Requirements 4.2, 4.3, 4.5**
    fc.assert(
      fc.property(carveStateArb, cellKeyArb, (base, key) => {
        const state = withCarved(base, 'uncarve', key, true);
        const after = carveCell(state, key);
        const expected = new Set(state.carved);
        expected.delete(key);
        expect(after.carved).toEqual(expected);
        for (const k of after.carved) expect(state.carved.has(k)).toBe(true);
        expect(after.carved.size).toBe(state.carved.size - 1);
        expect(after.history.length).toBe(state.history.length + 1);
        expect(after.history[after.history.length - 1]).toEqual(state.carved);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 3: A no-op carve action changes nothing, and repeating is idempotent
  it('Property 3: a no-op carve changes nothing and repeating an action is idempotent', () => {
    // **Validates: Requirements 4.4, 4.7**
    fc.assert(
      fc.property(carveStateArb, cellKeyArb, fc.boolean(), (base, key, useCarve) => {
        // No-op: carve of an already carved cell, or uncarve of an absent cell.
        const noop = withCarved(base, useCarve ? 'carve' : 'uncarve', key, useCarve);
        const same = carveCell(noop, key);
        expect(same.carved).toEqual(noop.carved);
        expect(same.history).toEqual(noop.history);
        expect(same.history.length).toBe(noop.history.length);

        // Idempotence: applying the action twice equals applying it once.
        const once = carveCell(base, key);
        const twice = carveCell(once, key);
        expect(twice.carved).toEqual(once.carved);
        expect(twice.history.length).toBe(once.history.length);
      }),
      { numRuns: 100 },
    );
  });
});

const invalidKeyArb: fc.Arbitrary<string> = fc.oneof(
  fc.string().filter((s) => parseCellKey(s) === null),
  fc
    .tuple(
      fc.integer({ min: -5, max: GRID_SIZE + 5 }),
      fc.integer({ min: -5, max: GRID_SIZE + 5 }),
    )
    .filter(([r, c]) => r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE)
    .map(([r, c]) => cellKey(r, c)),
  fc.constantFrom('', '1', '1-', '-1', '1-2-3', 'a-b', '1.5-2', '03-4', '10-0', '0-10', ' 1-1'),
);

describe('invalid key and stencil properties', () => {
  // Feature: jack, Property 4: Invalid cell keys are rejected without error
  it('Property 4: invalid cell keys are rejected without error', () => {
    // **Validates: Requirements 4.8**
    fc.assert(
      fc.property(carveStateArb, invalidKeyArb, (state, key) => {
        const after = carveCell(state, key);
        expect(after.carved).toEqual(state.carved);
        expect(after.history).toEqual(state.history);
        expect(after.history.length).toBe(state.history.length);
        expect(after.mode).toBe(state.mode);
        expect(after.lit).toBe(state.lit);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 5: Stencils only add carved cells, and only the stencil's cells
  it("Property 5: stencils only add carved cells, and only the stencil's cells", () => {
    // **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8**
    fc.assert(
      fc.property(
        carveStateArb,
        fc.constantFrom(EYES_STENCIL, MOUTH_STENCIL),
        fc.constantFrom('carve' as const, 'uncarve' as const),
        (base, stencil, mode) => {
          const state: CarveState = { ...base, mode };
          const after = applyStencil(state, stencil);
          const expected = new Set([...state.carved, ...stencil]);
          expect(after.carved).toEqual(expected);
          for (const k of state.carved) expect(after.carved.has(k)).toBe(true);
          expect(after.mode).toBe(state.mode);
          expect(after.lit).toBe(state.lit);

          const changed = expected.size !== state.carved.size;
          if (changed) {
            expect(after.history.length).toBe(state.history.length + 1);
            expect(after.history[after.history.length - 1]).toEqual(state.carved);
          } else {
            expect(after.history).toEqual(state.history);
          }

          const twice = applyStencil(after, stencil);
          expect(twice.carved).toEqual(after.carved);
          expect(twice.history).toEqual(after.history);
          expect(twice.mode).toBe(after.mode);
          expect(twice.lit).toBe(after.lit);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('toggle and undo properties', () => {
  // Feature: jack, Property 6: Mode toggling flips the mode and nothing else
  it('Property 6: mode toggling flips the mode and nothing else; twice is a round trip', () => {
    // **Validates: Requirements 6.1, 6.2, 6.4, 6.5**
    fc.assert(
      fc.property(carveStateArb, (state) => {
        const after = toggleMode(state);
        expect(after.mode).toBe(state.mode === 'carve' ? 'uncarve' : 'carve');
        expect(after.carved).toEqual(state.carved);
        expect(after.history).toEqual(state.history);
        expect(after.lit).toBe(state.lit);
        expect(toggleMode(after)).toEqual(state);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 7: Light toggling flips lit and nothing else
  it('Property 7: light toggling flips lit and nothing else, including from an empty carved set', () => {
    // **Validates: Requirements 8.1, 8.4, 8.6**
    fc.assert(
      fc.property(carveStateArb, fc.boolean(), (base, empty) => {
        const state: CarveState = empty ? { ...base, carved: new Set<string>() } : base;
        const after = toggleLit(state);
        expect(after.lit).toBe(!state.lit);
        expect(after.carved).toEqual(state.carved);
        expect(after.history).toEqual(state.history);
        expect(after.mode).toBe(state.mode);
        expect(toggleLit(after)).toEqual(state);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 8: Undo exactly reverses the most recent changing action
  it('Property 8: undo restores the previous carved set exactly and is a no-op on empty history', () => {
    // **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7**
    fc.assert(
      fc.property(
        carveStateArb,
        cellKeyArb,
        fc.constantFrom(EYES_STENCIL, MOUTH_STENCIL),
        fc.constantFrom('carve' as const, 'uncarve' as const, 'stencil' as const),
        (state, key, stencil, op) => {
          // Non-empty history: restores last entry, drops it, keeps mode/lit.
          if (state.history.length > 0) {
            const after = undo(state);
            expect(after.carved).toEqual(state.history[state.history.length - 1]);
            expect(after.history).toEqual(state.history.slice(0, -1));
            expect(after.history.length).toBe(state.history.length - 1);
            expect(after.mode).toBe(state.mode);
            expect(after.lit).toBe(state.lit);
          }

          // Empty history: exact no-op.
          const empty: CarveState = { ...state, history: [] };
          expect(undo(empty)).toEqual(empty);
          expect(undo(empty).history.length).toBe(0);

          // Undo after a changing op returns a state equal to before the op.
          const before: CarveState =
            op === 'stencil'
              ? state
              : withCarved(state, op, key, op === 'uncarve');
          const changed = op === 'stencil' ? applyStencil(before, stencil) : carveCell(before, key);
          expect(changed).not.toBe(before);
          expect(undo(changed)).toEqual(before);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// An op intent is resolved against the current state so that every resolved op changes `carved`:
// carve of an uncarved cell, uncarve of a carved cell, or a stencil containing a new cell.
const changingOpArb = fc.record({
  kind: fc.constantFrom('carve' as const, 'uncarve' as const, 'stencil' as const),
  pick: fc.nat(),
  stencil: fc.constantFrom(EYES_STENCIL, MOUTH_STENCIL),
});

interface ChangingOp {
  kind: 'carve' | 'uncarve' | 'stencil';
  pick: number;
  stencil: readonly string[];
}

function applyChangingOp(state: CarveState, op: ChangingOp): CarveState {
  const all: string[] = [];
  for (let r = 0; r < GRID_SIZE; r++) for (let c = 0; c < GRID_SIZE; c++) all.push(cellKey(r, c));
  const uncarved = all.filter((k) => !state.carved.has(k));
  const carved = all.filter((k) => state.carved.has(k));

  if (op.kind === 'stencil' && op.stencil.some((k) => !state.carved.has(k))) {
    return applyStencil(state, op.stencil);
  }
  if (op.kind === 'uncarve' && carved.length > 0) {
    return carveCell({ ...state, mode: 'uncarve' }, carved[op.pick % carved.length]);
  }
  // Carve (also the fallback when the requested op would not change anything).
  if (uncarved.length > 0) {
    return carveCell({ ...state, mode: 'carve' }, uncarved[op.pick % uncarved.length]);
  }
  return carveCell({ ...state, mode: 'uncarve' }, carved[op.pick % carved.length]);
}

describe('undo round-trip property', () => {
  // Feature: jack, Property 9: n changing operations followed by n undos restore the initial state
  it('Property 9: n changing operations followed by n undos restore the initial carved set and history length', () => {
    // **Validates: Requirements 7.6**
    fc.assert(
      fc.property(carveStateArb, fc.array(changingOpArb, { maxLength: 15 }), (initial, ops) => {
        let state = initial;
        for (const op of ops) {
          const next = applyChangingOp(state, op);
          expect(next.carved).not.toEqual(state.carved);
          state = next;
        }
        expect(state.history.length).toBe(initial.history.length + ops.length);
        for (let i = 0; i < ops.length; i++) state = undo(state);
        expect(state.carved).toEqual(initial.carved);
        expect(state.history.length).toBe(initial.history.length);
      }),
      { numRuns: 100 },
    );
  });
});

function cloneState(s: CarveState): CarveState {
  return { carved: new Set(s.carved), mode: s.mode, lit: s.lit, history: s.history.map((h) => new Set(h)) };
}

describe('snapshot properties', () => {
  // Feature: jack, Property 10: Snapshot never mutates state and has exactly the keys carved, lit, mode
  it('Property 10: snapshot never mutates state and has exactly the keys carved, lit, mode', () => {
    // **Validates: Requirements 10.4, 10.6**
    fc.assert(
      fc.property(carveStateArb, (state) => {
        const copy = cloneState(state);
        const snap = toSnapshot(state);
        expect(state).toEqual(copy);
        expect(Object.keys(snap).sort()).toEqual(['carved', 'lit', 'mode']);
        expect(snap.lit).toBe(state.lit);
        expect(snap.mode).toBe(state.mode);
        expect(toSnapshot(state)).not.toBe(snap);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 11: Snapshot's carved list is sorted by row then column with no duplicates
  it("Property 11: snapshot's carved list is sorted by row then column and has no duplicates", () => {
    // **Validates: Requirements 10.5**
    fc.assert(
      fc.property(carveStateArb, (state) => {
        const { carved } = toSnapshot(state);
        expect(new Set(carved).size).toBe(carved.length);
        expect(new Set(carved)).toEqual(state.carved);
        const pairs = carved.map((k) => parseCellKey(k)!);
        for (let i = 1; i < pairs.length; i++) {
          const { r: pr, c: pc } = pairs[i - 1];
          const { r, c } = pairs[i];
          expect(pr < r || (pr === r && pc < c)).toBe(true);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: jack, Property 12: Snapshot survives a JSON round trip
  it('Property 12: snapshot survives a JSON round trip', () => {
    // **Validates: Requirements 10.9**
    fc.assert(
      fc.property(carveStateArb, (state) => {
        const snap = toSnapshot(state);
        expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
      }),
      { numRuns: 100 },
    );
  });

  it('snapshot of the initial state is empty, unlit, carve mode', () => {
    // **Validates: Requirements 10.10**
    expect(toSnapshot(initCarveState())).toEqual({ carved: [], lit: false, mode: 'carve' });
  });
});
