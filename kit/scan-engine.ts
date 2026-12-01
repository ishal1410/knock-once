export type ScanNode = { id: string; children?: ScanNode[] };
export type ScanMode = 'linear' | 'row-column';
export type ScanConfig = { mode: ScanMode; dwellMs: number; refractoryMs: number };
export type ScanState = { path: number[]; lastStepAt: number; lastPressAt: number; step: number };
export type ScanEvent = { type: 'tick' | 'press'; now: number };

export function initScan(now: number): ScanState {
  return { path: [0], lastStepAt: now, lastPressAt: -Infinity, step: 0 };
}

// Returns the sibling array that `path` currently indexes into.
function scanOrderAt(nodes: ScanNode[], path: number[]): ScanNode[] {
  if (path.length >= 2) {
    return nodes[path[0]]?.children ?? [];
  }
  return nodes;
}

// Advances `path` by one step within the current scan order. Wrapping at the
// item level returns to the entered row (path length 1).
function nextPath(nodes: ScanNode[], cfg: ScanConfig, path: number[]): number[] {
  if (nodes.length === 0) return path;
  if (cfg.mode === 'row-column' && path.length >= 2) {
    const items = scanOrderAt(nodes, path);
    const next = path[1] + 1;
    return next < items.length ? [path[0], next] : [path[0]];
  }
  return [((path[0] ?? 0) + 1) % nodes.length];
}

// The single refractory check shared by every press branch.
function acceptPress(cfg: ScanConfig, s: ScanState, now: number): boolean {
  return now - s.lastPressAt >= cfg.refractoryMs;
}

export function activeId(nodes: ScanNode[], s: ScanState): string {
  if (nodes.length === 0) return '';
  return scanOrderAt(nodes, s.path)[s.path[s.path.length - 1]]?.id ?? '';
}

function moveTo(nodes: ScanNode[], s: ScanState, path: number[], now: number): ScanState {
  const next: ScanState = { ...s, path, lastStepAt: now };
  if (activeId(nodes, next) !== activeId(nodes, s)) next.step = s.step + 1;
  return next;
}

export function reduce(
  nodes: ScanNode[],
  cfg: ScanConfig,
  s: ScanState,
  e: ScanEvent
): { state: ScanState; selected: string | null } {
  if (nodes.length === 0) return { state: s, selected: null };

  if (e.type === 'tick') {
    // A highlight that a press just moved must outlast the refractory window,
    // otherwise the next press cannot land on it (Requirements 2.2, 5.1).
    const elapsed = e.now - s.lastStepAt;
    if (elapsed < cfg.dwellMs) return { state: s, selected: null };
    // A tick at the exact end of the window must not beat a press at that instant.
    if (cfg.refractoryMs > 0 && s.lastStepAt === s.lastPressAt && elapsed <= cfg.refractoryMs) {
      return { state: s, selected: null };
    }
    const path = nextPath(nodes, cfg, s.path);
    const moved = moveTo(nodes, s, path, e.now);
    // Automatic return from a row opens a Refractory_Window at the return, like
    // an accepted press does (Requirement 7.4). Through the hold above, the row
    // then also stays highlighted past that window (Requirement 5.1).
    if (s.path.length === 2 && path.length === 1) moved.lastPressAt = e.now;
    return { state: moved, selected: null };
  }

  if (!acceptPress(cfg, s, e.now)) return { state: s, selected: null };
  const pressed: ScanState = { ...s, lastPressAt: e.now };

  if (cfg.mode === 'row-column' && s.path.length === 1) {
    const row = nodes[s.path[0]];
    if (row?.children && row.children.length > 0) {
      return { state: moveTo(nodes, pressed, [s.path[0], 0], e.now), selected: null };
    }
  }

  // Linear press, item press, or a childless row (treated as a leaf).
  const selected = activeId(nodes, s);
  return { state: moveTo(nodes, pressed, [0], e.now), selected };
}
