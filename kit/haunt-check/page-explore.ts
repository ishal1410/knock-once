// Pure page-mode state exploration. The page runner supplies callbacks that
// drive the browser; this file only decides which states and operations to test.
import type { OpClass } from './classify.ts';

export type StateView<Op> = { key: string; ops: Op[] };

/** Result of testing one operation in one state. `live: false` means it could not be operated there (disabled, hidden, covered). */
export type Outcome<D> =
  | { live: false; reason?: string }
  | { live: true; cls: OpClass; nextKey: string | null; detail: D; reason?: string };

export type Explored<Op, D> = {
  op: Op;
  cls: OpClass;
  /** Switch-operable PASS operations that led to the state where `cls` was observed. */
  prefix: Op[];
  detail: D | null;
  reason?: string;
};

export type ExploreOptions<Op, D> = {
  /** Load a fresh page, replay `prefix` with the switch, and report the state key and the operations found. */
  view(prefix: Op[]): Promise<StateView<Op>>;
  /** Test `op` in the state reached by `prefix`. May throw; a throw never stops the run. */
  test(prefix: Op[], op: Op): Promise<Outcome<D>>;
  /** Longest prefix explored. Defaults to 2. */
  maxDepth?: number;
  /** Most distinct states explored, start included. Defaults to 50. */
  maxStates?: number;
  /** Checked before every view and test. When true the exploration stops and the result is truncated. */
  shouldStop?: () => boolean;
  /** Called when a test starts: 1-based state number, 1-based operation index, operations tested in this state. */
  onProgress?: (p: { state: number; index: number; total: number }) => void;
  /** Operations of one state tested at the same time. Defaults to 1. */
  concurrency?: number;
};

export type ExploreResult<Op, D> = {
  results: Explored<Op, D>[];
  states: number;
  /** True when the state cap or the stop signal ended the search early. */
  truncated: boolean;
  /** True when `shouldStop` ended the search. */
  stopped: boolean;
};

export const DISABLED_EVERYWHERE = 'disabled in all explored states';
export const NOT_TESTED_BUDGET = 'not tested: time budget ran out';

const rank = (cls: OpClass): number => (cls === 'PASS' ? 2 : cls === 'INCONCLUSIVE' ? 1 : 3);
const isFail = (cls: OpClass): boolean => rank(cls) === 3;

export async function explorePage<Op extends { id: string }, D>(
  opts: ExploreOptions<Op, D>,
): Promise<ExploreResult<Op, D>> {
  const maxDepth = opts.maxDepth ?? 2;
  const maxStates = opts.maxStates ?? 50;

  const best = new Map<string, Explored<Op, D> | null>(); // null: seen but never live
  const firstOp = new Map<string, Op>();
  const seen = new Set<string>();
  const queue: Op[][] = [[]];
  const tested = new Set<string>();
  const concurrency = Math.max(1, opts.concurrency ?? 1);
  const shouldStop = opts.shouldStop ?? (() => false);
  let truncated = false;
  let stopped = false;
  let stateNo = 0;

  for (let head = 0; head < queue.length; head++) {
    const prefix = queue[head];
    if (head > 0 && shouldStop()) {
      stopped = true;
      break;
    }
    let view: StateView<Op>;
    if (prefix.length === 0) {
      view = await opts.view(prefix); // the start page must load
      seen.add(view.key);
    } else {
      try {
        view = await opts.view(prefix);
      } catch {
        continue;
      }
    }

    stateNo++;
    const state = stateNo;
    for (const op of view.ops) {
      if (!firstOp.has(op.id)) {
        firstOp.set(op.id, op);
        best.set(op.id, null);
      }
    }
    // A failure outranks everything, so an operation that already failed needs no further tests.
    // Operations with no live result yet go first, so a stop signal costs retests before first coverage.
    const priority = (op: Op): number => {
      const b = best.get(op.id);
      return !b ? 0 : b.cls === 'PASS' ? 2 : 1;
    };
    const todo = view.ops
      .filter((op) => {
        const b = best.get(op.id);
        return !(b && isFail(b.cls));
      })
      .map((op, i) => ({ op, i }))
      .sort((a, b) => priority(a.op) - priority(b.op) || a.i - b.i)
      .map((x) => x.op);

    const outcomes: (Outcome<D> | undefined)[] = new Array(todo.length).fill(undefined);
    let nextIndex = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const i = nextIndex++;
        if (i >= todo.length) return;
        if (shouldStop()) {
          stopped = true;
          return;
        }
        opts.onProgress?.({ state, index: i + 1, total: todo.length });
        try {
          outcomes[i] = await opts.test(prefix, todo[i]);
        } catch (err) {
          outcomes[i] = { live: true, cls: 'INCONCLUSIVE', nextKey: null, detail: null as D, reason: `error: ${(err as Error).message}` };
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));

    for (let i = 0; i < todo.length; i++) {
      const op = todo[i];
      const out = outcomes[i];
      if (out === undefined) continue;
      tested.add(op.id);
      if (!out.live) continue;

      const cur = best.get(op.id) ?? null;
      if (cur === null || rank(out.cls) > rank(cur.cls)) {
        best.set(op.id, { op, cls: out.cls, prefix, detail: out.detail, reason: out.reason });
      }

      if (out.cls === 'PASS' && out.nextKey !== null && !seen.has(out.nextKey) && prefix.length < maxDepth) {
        if (seen.size >= maxStates) {
          truncated = true;
        } else {
          seen.add(out.nextKey);
          queue.push([...prefix, op]);
        }
      }
    }
  }

  const results: Explored<Op, D>[] = [];
  for (const [id, op] of firstOp) {
    const b = best.get(id) ?? null;
    const reason = tested.has(id) ? DISABLED_EVERYWHERE : NOT_TESTED_BUDGET;
    results.push(b ?? { op, cls: 'INCONCLUSIVE', prefix: [], detail: null, reason });
  }
  return { results, states: seen.size, truncated: truncated || stopped, stopped };
}
