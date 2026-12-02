// Home: the parlour door. Pure helpers plus the scanner mount.
import { mountScanner } from '../../kit/registry.ts';
import type { ScanAction, ScanRow, Scanner } from '../../kit/registry.ts';

export const DWELLS = [1000, 1500, 2000] as const;
const DWELL_LABELS: Record<number, string> = { 1000: 'Normal', 1500: 'Slow', 2000: 'Slower' };
export const DWELL_KEY = 'knock.dwell';
export const RT_PATH = './apps/rapping-table/';
export const JACK_PATH = './apps/jack/';

/** Normal -> Slow -> Slower -> Normal. Anything unknown returns to 1000, never below. */
export function nextDwell(ms: number): number {
  const i = DWELLS.indexOf(ms as (typeof DWELLS)[number]);
  return i < 0 ? DWELLS[0] : DWELLS[(i + 1) % DWELLS.length];
}

export function doorHref(path: string, ms: number): string {
  return `${path}?dwell=${ms}`;
}

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export type HomeDeps = {
  document: Document;
  navigate: (href: string) => void;
  storage?: StorageLike;
};

export type Home = { scanner: Scanner; rows: ScanRow[] };

function byId(doc: Document, id: string): HTMLElement {
  const el = doc.querySelector(`[id="${id}"]`) as HTMLElement | null;
  if (!el) throw new Error(`home: missing element #${id}`);
  return el;
}

function readDwell(storage: StorageLike | undefined): number {
  try {
    const n = Number(storage?.getItem(DWELL_KEY));
    return DWELLS.includes(n as (typeof DWELLS)[number]) ? n : DWELLS[0];
  } catch {
    return DWELLS[0];
  }
}

export function mountHome(deps: HomeDeps): Home {
  const doc = deps.document;
  const main = byId(doc, 'home');
  const rtEl = byId(doc, 'door-rt');
  const jackEl = byId(doc, 'door-jack');
  const speedEl = byId(doc, 'speed');

  let dwell = readDwell(deps.storage);

  function render(): void {
    rtEl.setAttribute('href', doorHref(RT_PATH, dwell));
    jackEl.setAttribute('href', doorHref(JACK_PATH, dwell));
    speedEl.textContent = `Scan speed: ${DWELL_LABELS[dwell]}`;
  }

  const items: ScanAction[] = [
    { id: 'rt', label: 'Rapping Table', element: rtEl, run: () => deps.navigate(doorHref(RT_PATH, dwell)) },
    { id: 'jack', label: 'Jack', element: jackEl, run: () => deps.navigate(doorHref(JACK_PATH, dwell)) },
    {
      id: 'speed',
      label: 'Scan speed',
      element: speedEl,
      run: () => {
        dwell = nextDwell(dwell);
        try {
          deps.storage?.setItem(DWELL_KEY, String(dwell));
        } catch {
          // Storage can be blocked; the choice then lasts for this visit only.
        }
        render();
      },
    },
  ];
  const rows: ScanRow[] = [{ id: 'home', element: main, items }];

  render();
  const scanner = mountScanner({ mode: 'linear', rows, screen: 'home', snapshot: () => ({ dwell }) });
  return { scanner, rows };
}
