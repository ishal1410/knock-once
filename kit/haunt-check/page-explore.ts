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
};

export type ExploreResult<Op, D> = { results: Explored<Op, D>[]; states: number; truncated: boolean };

export const DISABLED_EVERYWHERE = 'disabled in all explored states';

const rank = (cls: OpClass): number => (cls === 'PASS' ? 2 : cls === 'INCONCLUSIVE' ? 1 : 3);

export async function explorePage<Op extends { id: string }, D>(
  opts: ExploreOptions<Op, D>,
): Promise<ExploreResult<Op, D>> {
  const maxDepth = opts.maxDepth ?? 2;
  const maxStates = opts.maxStates ?? 50;

  const best = new Map<string, Explored<Op, D> | null>(); // null: seen but never live
  const firstOp = new Map<string, Op>();
  const seen = new Set<string>();
  const queue: Op[][] = [[]];
  let truncated = false;

  for (let head = 0; head < queue.length; head++) {
    const prefix = queue[head];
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

    for (const op of view.ops) {
      if (!firstOp.has(op.id)) {
        firstOp.set(op.id, op);
        best.set(op.id, null);
      }
      let out: Outcome<D>;
      try {
        out = await opts.test(prefix, op);
      } catch (err) {
        out = { live: true, cls: 'INCONCLUSIVE', nextKey: null, detail: null as D, reason: `error: ${(err as Error).message}` };
      }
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
    results.push(b ?? { op, cls: 'INCONCLUSIVE', prefix: [], detail: null, reason: DISABLED_EVERYWHERE });
  }
  return { results, states: seen.size, truncated };
}
