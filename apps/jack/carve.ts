import { parseCellKey } from './grid.ts';

export type Mode = 'carve' | 'uncarve';

export type CarveState = {
  carved: ReadonlySet<string>;
  mode: Mode;
  lit: boolean;
  history: ReadonlyArray<ReadonlySet<string>>;
};

export type Snapshot = { carved: string[]; lit: boolean; mode: Mode };

export function initCarveState(): CarveState {
  return { carved: new Set<string>(), mode: 'carve', lit: false, history: [] };
}

/** Applies the current Mode to one Cell_Key. Returns `state` itself if nothing changes. */
export function carveCell(state: CarveState, key: string): CarveState {
  if (parseCellKey(key) === null) return state;
  const has = state.carved.has(key);
  if (state.mode === 'carve' ? has : !has) return state;
  const next = new Set(state.carved);
  if (state.mode === 'carve') next.add(key);
  else next.delete(key);
  return { ...state, carved: next, history: [...state.history, state.carved] };
}

/** Unions the stencil's cells into carved regardless of mode. Returns `state` itself if already a subset. */
export function applyStencil(state: CarveState, stencilCells: readonly string[]): CarveState {
  let changed = false;
  const next = new Set(state.carved);
  for (const k of stencilCells) {
    if (!next.has(k)) {
      next.add(k);
      changed = true;
    }
  }
  if (!changed) return state;
  return { ...state, carved: next, history: [...state.history, state.carved] };
}

export function toggleMode(state: CarveState): CarveState {
  return { ...state, mode: state.mode === 'carve' ? 'uncarve' : 'carve' };
}

/** Restores the last history entry and drops it; unchanged on empty history. */
export function undo(state: CarveState): CarveState {
  if (state.history.length === 0) return state;
  const last = state.history[state.history.length - 1];
  return { ...state, carved: last, history: state.history.slice(0, -1) };
}

export function toggleLit(state: CarveState): CarveState {
  return { ...state, lit: !state.lit };
}

/** carved sorted by row then column. Fresh object; never mutates `state`. */
export function toSnapshot(state: CarveState): Snapshot {
  const rc = (k: string): [number, number] => {
    const p = parseCellKey(k);
    return p ? [p.r, p.c] : [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER];
  };
  const carved = [...state.carved].sort((a, b) => {
    const [ar, ac] = rc(a);
    const [br, bc] = rc(b);
    return ar - br || ac - bc || (a < b ? -1 : a > b ? 1 : 0);
  });
  return { carved, lit: state.lit, mode: state.mode };
}
