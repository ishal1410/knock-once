// Pure kit-mode state search: state keys, a BFS frontier stepper, and trap detection.

export type SwitchStep = { selector: string; key: string };
// Compatible with the Trap shape in design.md (report.ts is not yet present).
export type Trap = { selector: string; switchPath: SwitchStep[] };

/** Query parameters the scan kit controls; they do not identify a page. */
const TIMING_PARAMS = new Set(['dwell', 'refractory']);

function pageKey(url: string): string {
  try {
    const u = new URL(url);
    const params = [...u.searchParams]
      .filter(([k]) => !TIMING_PARAMS.has(k))
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join('&');
    return `${u.origin}${u.pathname}?${params}`;
  } catch {
    return url;
  }
}

/**
 * The destination URL when going from `from` to `to` leaves the page (a different
 * origin, path or query other than dwell/refractory), else null. Hash changes stay on the page.
 * An action that does this is an exit: it is never explored beyond.
 */
export function exitDestination(from: string, to: string): string | null {
  return pageKey(from) === pageKey(to) ? null : to;
}

export type KitState = { screen: string | undefined; actionIds: string[] };

export function stateKey(state: KitState): string {
  return `${state.screen ?? ''}|${state.actionIds.slice().sort().join(',')}`;
}

export type KitNode = { key: string; state: KitState; path: string[] };

export type Frontier = {
  /** Offer a discovered state; returns true when it is new (and queued). */
  offer(state: KitState, path: string[]): boolean;
  /** Next unexplored node in breadth-first order, or undefined when done. */
  next(): KitNode | undefined;
  visited(): ReadonlySet<string>;
};

export function createFrontier(): Frontier {
  const seen = new Set<string>();
  const queue: KitNode[] = [];
  let head = 0;
  return {
    offer(state, path) {
      const key = stateKey(state);
      if (seen.has(key)) return false;
      seen.add(key);
      queue.push({ key, state, path: path.slice() });
      return true;
    },
    next() {
      return head < queue.length ? queue[head++] : undefined;
    },
    visited() {
      return seen;
    },
  };
}

/** A recorded transition: `path` is the switch path that reached `to`; `selector` identifies the `to` state's element. */
export type KitEdge = { from: string; to: string; selector: string; path: SwitchStep[] };

export function findTraps(edges: KitEdge[], startKey: string): Trap[] {
  // Forward BFS from start, remembering the first edge that reached each key.
  const outgoing = new Map<string, KitEdge[]>();
  const incoming = new Map<string, string[]>();
  for (const e of edges) {
    (outgoing.get(e.from) ?? outgoing.set(e.from, []).get(e.from)!).push(e);
    (incoming.get(e.to) ?? incoming.set(e.to, []).get(e.to)!).push(e.from);
  }
  const reached = new Map<string, Trap>();
  reached.set(startKey, { selector: '', switchPath: [] });
  const order: string[] = [startKey];
  for (let i = 0; i < order.length; i++) {
    for (const e of outgoing.get(order[i]) ?? []) {
      if (reached.has(e.to)) continue;
      reached.set(e.to, { selector: e.selector, switchPath: e.path.slice() });
      order.push(e.to);
    }
  }
  // Backward BFS from start: keys that can get back to start.
  const canReturn = new Set<string>([startKey]);
  const stack = [startKey];
  while (stack.length) {
    const k = stack.pop()!;
    for (const from of incoming.get(k) ?? []) {
      if (!canReturn.has(from)) {
        canReturn.add(from);
        stack.push(from);
      }
    }
  }
  return order.filter((k) => !canReturn.has(k)).map((k) => reached.get(k)!);
}
