// Page-mode driver: finds mouse-operable elements, then checks that each one
// can also be operated with the switch (Tab + Enter/Space) alone.
import type { Browser, Page } from 'playwright-core';
import { freshPage } from './browser.ts';
import { classifyPage, digestsEqual } from './classify.ts';
import { discoverOperations } from './discover.ts';
import type { DiscoveredOp } from './discover.ts';
import type { OperationRecord, Trap } from './report.ts';
import { digestPage, extraKeysRun, pointerRun, switchRun, tabCycleCheck } from './runs.ts';

export type PageRunOptions = {
  /** Dwell in ms recorded in the report. Defaults to 1000. */
  dwellMs?: number;
  log?: (line: string) => void;
};

export type PageRunResult = {
  dwellMs: number;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
};

export const DEFAULT_PAGE_DWELL_MS = 1000;

/** Run `fn` on a fresh page and always close its context afterwards. */
async function withFreshPage<T>(browser: Browser, url: string, fn: (page: Page) => Promise<T>): Promise<T> {
  const page = await freshPage(browser, url);
  try {
    return await fn(page);
  } finally {
    await page.context().close();
  }
}

export async function runPageMode(browser: Browser, url: string, opts: PageRunOptions = {}): Promise<PageRunResult> {
  const dwellMs = opts.dwellMs ?? DEFAULT_PAGE_DWELL_MS;
  const log = opts.log ?? (() => {});

  const ops: DiscoveredOp[] = await withFreshPage(browser, url, discoverOperations);
  log(`discovered ${ops.length} operation(s)`);
  const baseline = await withFreshPage(browser, url, digestPage);

  const operations: OperationRecord[] = [];
  for (const op of ops) {
    const pointerDigest = await withFreshPage(browser, url, (p) => pointerRun(p, op));
    const sw = await withFreshPage(browser, url, (p) => switchRun(p, op));
    const extra = await withFreshPage(browser, url, (p) => extraKeysRun(p, op));

    const pointerChanged = !digestsEqual(pointerDigest, baseline);
    const switchChanged = !digestsEqual(sw.digest, baseline);
    const extraKeysChanged = !digestsEqual(extra.after, extra.before);

    operations.push({
      id: op.id,
      class: classifyPage(op.kind, pointerChanged, switchChanged, extraKeysChanged, op.staticPointerOnly === true),
      selector: op.selector,
      switchPath: sw.switchPath,
      scanSteps: sw.tabCount,
    });
  }

  const trap = await withFreshPage(browser, url, tabCycleCheck);
  const traps: Trap[] = trap ? [trap] : [];

  return { dwellMs, worstScanSteps: 0, operations, traps };
}
