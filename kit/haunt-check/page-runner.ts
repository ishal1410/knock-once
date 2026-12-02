// Page-mode driver: finds mouse-operable elements, then checks that each one
// can also be operated with the switch (Tab + Enter/Space) alone. Operations are
// tested on the fresh page and again in every state reached by up to two
// switch-operable PASS operations, so controls that start disabled get tested live.
import type { Browser, Page } from 'playwright-core';
import { freshPage } from './browser.ts';
import { classifyPage, digestsEqual } from './classify.ts';
import type { StateDigest } from './classify.ts';
import { discoverOperations } from './discover.ts';
import type { DiscoveredOp } from './discover.ts';
import { explorePage } from './page-explore.ts';
import type { Outcome } from './page-explore.ts';
import type { OperationRecord, SwitchStep, Trap } from './report.ts';
import { digestPage, extraKeysRunNav, isLive, pointerRunNav, switchRun, tabCycleCheck } from './runs.ts';

export type PageRunOptions = {
  /** Dwell in ms recorded in the report. Defaults to 1000. */
  dwellMs?: number;
  /** Longest chain of PASS operations explored. Defaults to 2. */
  maxDepth?: number;
  /** Most distinct page states explored. Defaults to 50. */
  maxStates?: number;
  /** Run time budget in ms. When it runs out the exploration stops and the result is truncated. Defaults to 150000. */
  budgetMs?: number;
  /** Operations of one state tested at the same time. Defaults to 2; more parallel pages starve each other and turn real findings into timeouts. */
  concurrency?: number;
  log?: (line: string) => void;
};

export type PageRunResult = {
  dwellMs: number;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
  /** True when the state cap or the time budget stopped the exploration early. */
  truncated: boolean;
  truncatedReason?: string;
};

export const DEFAULT_PAGE_DWELL_MS = 1000;
export const DEFAULT_PAGE_BUDGET_MS = 150_000;
/** Per-action timeout so a disabled or covered element fails fast instead of waiting 30 s. */
export const ACTION_TIMEOUT_MS = 2000;

type Detail = { switchPath: SwitchStep[]; scanSteps: number; destination?: string };

/** Run `fn` on a fresh page and always close its context afterwards. */
async function withFreshPage<T>(browser: Browser, url: string, fn: (page: Page) => Promise<T>): Promise<T> {
  const page = await freshPage(browser, url);
  page.setDefaultTimeout(ACTION_TIMEOUT_MS);
  try {
    return await fn(page);
  } finally {
    await page.context().close().catch(() => undefined);
  }
}

const digestKey = (d: StateDigest): string =>
  JSON.stringify([
    d.htmlLength,
    d.classNames,
    d.text,
    Object.keys(d.ariaValues)
      .sort()
      .map((k) => [k, d.ariaValues[k]]),
  ]);

/** Replay `prefix` with the switch. Throws when an operation in it can no longer be reached. */
async function replay(page: Page, prefix: DiscoveredOp[]): Promise<Detail> {
  const switchPath: SwitchStep[] = [];
  let scanSteps = 0;
  for (const op of prefix) {
    const r = await switchRun(page, op);
    switchPath.push(...r.switchPath);
    scanSteps += r.tabCount;
    if (!r.reached) throw new Error(`prefix replay could not reach ${op.id}`);
  }
  return { switchPath, scanSteps };
}

export async function runPageMode(browser: Browser, url: string, opts: PageRunOptions = {}): Promise<PageRunResult> {
  const dwellMs = opts.dwellMs ?? DEFAULT_PAGE_DWELL_MS;
  const log = opts.log ?? (() => {});
  const budgetMs = opts.budgetMs ?? DEFAULT_PAGE_BUDGET_MS;
  const started = Date.now();
  const elapsed = (): number => Date.now() - started;
  const secs = (): string => (elapsed() / 1000).toFixed(1);

  const test = async (prefix: DiscoveredOp[], op: DiscoveredOp): Promise<Outcome<Detail>> => {
    // Pointer run. A disabled, hidden or covered element is not live in this state.
    const pointer = await withFreshPage(browser, url, async (p) => {
      await replay(p, prefix);
      if (!(await isLive(p, op))) return null;
      const before = await digestPage(p);
      const r = await pointerRunNav(p, op);
      return r === null ? null : { before, after: r.after ?? before, navigated: r.navigated };
    });
    if (pointer === null) return { live: false };

    // Sequential on purpose: on animated pages a slower, contended page drifts and flips the extra-keys result.
    const sw = await withFreshPage(browser, url, async (p) => {
      const pre = await replay(p, prefix);
      const before = await digestPage(p);
      const r = await switchRun(p, op);
      return { pre, before, ...r };
    });
    const extra = await withFreshPage(browser, url, async (p) => {
      await replay(p, prefix);
      return extraKeysRunNav(p, op);
    });

    // Leaving for another URL counts as a state change for each run.
    const pointerChanged = pointer.navigated !== null || !digestsEqual(pointer.after, pointer.before);
    // If the switch could not even focus the element, it had no effect, whatever the page did meanwhile.
    const switchChanged = sw.reached && (sw.navigated !== null || !digestsEqual(sw.digest, sw.before));
    const extraKeysChanged = extra.navigated !== null || !digestsEqual(extra.after, extra.before);
    const cls = classifyPage(op.kind, pointerChanged, switchChanged, extraKeysChanged, op.staticPointerOnly === true);
    const detail: Detail = {
      switchPath: [...sw.pre.switchPath, ...sw.switchPath],
      scanSteps: sw.pre.scanSteps + sw.tabCount,
    };
    // An exit: the switch navigated away. Report the destination and never explore beyond it.
    if (sw.navigated !== null && cls === 'PASS') {
      detail.destination = sw.navigated;
      return { live: true, cls, nextKey: null, detail };
    }
    return {
      live: true,
      cls,
      nextKey: switchChanged ? digestKey(sw.digest) : null,
      detail,
      reason: cls === 'INCONCLUSIVE' ? 'no state change seen with pointer or switch' : undefined,
    };
  };

  let views = 0;
  const explored = await explorePage<DiscoveredOp, Detail>({
    maxDepth: opts.maxDepth,
    maxStates: opts.maxStates,
    concurrency: opts.concurrency ?? 2,
    shouldStop: () => elapsed() >= budgetMs,
    onProgress: (p) => log(`progress: state ${p.state}, operation ${p.index}/${p.total}, ${secs()} s elapsed`),
    view: (prefix) =>
      withFreshPage(browser, url, async (p) => {
        await replay(p, prefix);
        const key = digestKey(await digestPage(p));
        const ops = await discoverOperations(p);
        views++;
        log(`state ${views}${prefix.length ? ' after ' + prefix.map((o) => o.id).join(' > ') : ''}: ${ops.length} operation(s)`);
        return { key, ops };
      }),
    test: async (prefix, op) => {
      try {
        return await test(prefix, op);
      } catch (err) {
        log(`${op.id}: error: ${(err as Error).message.split('\n')[0]}`);
        throw err;
      }
    },
  });

  const operations: OperationRecord[] = explored.results.map((r) => {
    const rec: OperationRecord = {
      id: r.op.id,
      class: r.cls,
      selector: r.op.selector,
      switchPath: r.detail?.switchPath ?? [],
      scanSteps: r.detail?.scanSteps ?? 0,
    };
    if (r.reason !== undefined) rec.reason = r.reason;
    if (r.detail?.destination !== undefined) rec.destination = r.detail.destination;
    return rec;
  });
  let worstScanSteps = 0;
  for (const o of operations) if (o.scanSteps > worstScanSteps) worstScanSteps = o.scanSteps;

  const trap = await withFreshPage(browser, url, tabCycleCheck).catch(() => null);
  const traps: Trap[] = trap ? [trap] : [];

  const result: PageRunResult = { dwellMs, worstScanSteps, operations, traps, truncated: explored.truncated };
  if (explored.stopped) result.truncatedReason = `time budget of ${budgetMs} ms ran out after ${secs()} s`;
  return result;
}
