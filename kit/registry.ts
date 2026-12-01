import { initScan, reduce } from './scan-engine.ts';
import type { ScanConfig, ScanMode, ScanNode, ScanState } from './scan-engine.ts';
import { bindSwitch } from './switch.ts';

export type ScanAction = { id: string; label: string; element: HTMLElement; run: () => void };
export type ScanRow = { id: string; element: HTMLElement; items: ScanAction[] };

export type MountOptions = {
  mode: ScanMode;
  rows: ScanRow[];
  snapshot?: () => unknown;
  screen?: string;
  clock?: () => number;
  setIntervalFn?: (handler: () => void, ms: number) => unknown;
  clearIntervalFn?: (id: any) => void;
  windowTarget?: Window;
};

export type Scanner = {
  setRows(rows: ScanRow[]): void;
  destroy(): void;
};

const TICK_MS = 50;
const DEFAULT_DWELL_MS = 1000;
const DEFAULT_REFRACTORY_MS = 300;
// A Rap_Pulse stays for this many ticks (about 100 ms) unless replaced sooner.
const PULSE_TICKS = 2;

const ATTR_ACTION = 'data-scan-action';
const ATTR_GROUP = 'data-scan-group';
const ATTR_ACTIVE = 'data-scan-active';
const ATTR_PULSE = 'data-scan-pulse';

let current: Scanner | null = null;

function readMs(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name);
  if (raw === null || !/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : fallback;
}

export function mountScanner(opts: MountOptions): Scanner {
  if (current) current.destroy();

  const win: any = opts.windowTarget ?? window;
  // Monotonic: a system clock change must not freeze the highlight or presses.
  const clock = opts.clock ?? (() => performance.now());
  const startInterval = opts.setIntervalFn ?? ((h: () => void, ms: number) => setInterval(h, ms));
  const stopInterval = opts.clearIntervalFn ?? ((id: any) => clearInterval(id));

  const params = new URLSearchParams(String(win.location?.search ?? ''));
  const cfg: ScanConfig = {
    mode: opts.mode,
    dwellMs: readMs(params, 'dwell', DEFAULT_DWELL_MS),
    refractoryMs: readMs(params, 'refractory', DEFAULT_REFRACTORY_MS),
  };

  let destroyed = false;
  let mounted = false;
  let rows: ScanRow[] = [];
  // Scannable structure derived from `rows`.
  let scanRows: ScanRow[] = []; // row-column: rows with at least one item
  let flat: ScanAction[] = []; // linear: every item in order
  let nodes: ScanNode[] = [];
  let state: ScanState = initScan(clock());
  let activeEl: HTMLElement | null = null;
  let pulseEl: HTMLElement | null = null;
  let pulseAge = 0;
  let lastWrittenStep: number | null = null;
  let actionsById = new Map<string, ScanAction>();

  function rebuild(): void {
    scanRows = rows.filter((r) => r.items.length > 0);
    flat = rows.flatMap((r) => r.items);
    actionsById = new Map(flat.map((a) => [a.id, a]));
    nodes =
      cfg.mode === 'linear'
        ? flat.map((a) => ({ id: a.id }))
        : scanRows.map((r) => ({ id: r.id, children: r.items.map((a) => ({ id: a.id })) }));
  }

  function elementAt(path: number[]): HTMLElement | null {
    if (nodes.length === 0) return null;
    if (cfg.mode === 'linear') return flat[path[0]]?.element ?? null;
    const row = scanRows[path[0]];
    if (!row) return null;
    return path.length >= 2 ? row.items[path[1]]?.element ?? null : row.element;
  }

  function actionAt(path: number[]): ScanAction | null {
    if (cfg.mode === 'linear') return flat[path[0]] ?? null;
    return scanRows[path[0]]?.items[path[1] ?? 0] ?? null;
  }

  function applyAttributes(): void {
    for (const r of rows) {
      r.element.setAttribute(ATTR_GROUP, r.id);
      for (const a of r.items) a.element.setAttribute(ATTR_ACTION, a.id);
    }
  }

  function stripAttributes(): void {
    for (const r of rows) {
      for (const el of [r.element, ...r.items.map((a) => a.element)]) {
        el.removeAttribute(ATTR_ACTION);
        el.removeAttribute(ATTR_GROUP);
        el.removeAttribute(ATTR_ACTIVE);
        el.removeAttribute(ATTR_PULSE);
      }
    }
    activeEl = null;
    pulseEl = null;
  }

  function clearPulse(): void {
    if (pulseEl) pulseEl.removeAttribute(ATTR_PULSE);
    pulseEl = null;
  }

  function showPulse(el: HTMLElement | null): void {
    clearPulse();
    if (!el) return;
    el.setAttribute(ATTR_PULSE, 'true');
    pulseEl = el;
    pulseAge = 0;
  }

  function render(): void {
    const next = elementAt(state.path);
    if (next !== activeEl) {
      if (activeEl) activeEl.removeAttribute(ATTR_ACTIVE);
      if (next) next.setAttribute(ATTR_ACTIVE, 'true');
      activeEl = next;
    }
    if (state.step !== lastWrittenStep) {
      document.body.dataset.scanStep = String(state.step);
      lastWrittenStep = state.step;
    }
  }

  function onTick(): void {
    if (destroyed) return;
    if (pulseEl && ++pulseAge >= PULSE_TICKS) clearPulse();
    state = reduce(nodes, cfg, state, { type: 'tick', now: clock() }).state;
    render();
  }

  function onPress(p: { now: number }): void {
    if (destroyed) return;
    const before = state;
    const res = reduce(nodes, cfg, before, { type: 'press', now: p.now });
    if (res.state === before) return; // ignored: refractory or nothing to scan
    const pressedEl = elementAt(before.path);
    const action = res.selected !== null ? actionAt(before.path) : null;
    state = res.state;
    render();
    showPulse(pressedEl);
    if (action) action.run();
  }

  function setRows(next: ScanRow[]): void {
    if (destroyed) return;
    stripAttributes();
    rows = next;
    rebuild();
    const prevStep = state.step;
    state = initScan(clock());
    // The highlight moves to the first node, so the step counter keeps counting up.
    state.step = prevStep + (mounted && nodes.length > 0 ? 1 : 0);
    applyAttributes();
    render();
  }

  function destroy(): void {
    if (destroyed) return;
    destroyed = true;
    stopInterval(intervalId);
    stopSwitch();
    if (win.__knock === knock) delete win.__knock;
    stripAttributes();
    delete document.body.dataset.scanStep;
    if (current === scanner) current = null;
  }

  const knock = {
    get screen(): string | undefined {
      return opts.screen;
    },
    get active(): string | null {
      const el = document.querySelector(`[${ATTR_ACTIVE}="true"]`);
      if (!el) return null;
      return el.getAttribute(ATTR_ACTION) ?? el.getAttribute(ATTR_GROUP);
    },
    get step(): number {
      return Number(document.body.dataset.scanStep ?? '0') || 0;
    },
    actions(): { id: string; label: string }[] {
      return [...actionsById.values()].map((a) => ({ id: a.id, label: a.label }));
    },
    run(id: string): void {
      const a = actionsById.get(id);
      if (!a) throw new Error(`unknown action id: ${id}`);
      a.run();
    },
    snapshot(): unknown {
      return opts.snapshot ? opts.snapshot() : undefined;
    },
  };

  const scanner: Scanner = { setRows, destroy };
  const stopSwitch = bindSwitch(win, onPress, clock);
  const intervalId = startInterval(onTick, TICK_MS);
  current = scanner;
  win.__knock = knock;

  setRows(opts.rows);
  mounted = true;
  return scanner;
}
