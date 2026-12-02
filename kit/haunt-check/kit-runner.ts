// Kit-mode driver: breadth-first search over real app states using only
// switch selections, checking each action against a direct window.__knock.run oracle.
import type { Browser, Page } from 'playwright-core';
import { freshPage } from './browser.ts';
import { classifyKit } from './classify.ts';
import { createFrontier, findTraps, stateKey } from './kit-search.ts';
import type { KitEdge, KitState } from './kit-search.ts';
import type { OperationRecord, SwitchStep, Trap } from './report.ts';
import { switchSelectAction } from './switch-select.ts';

export type KitRunOptions = {
  /** Dwell in ms; added to the URL as ?dwell=. Defaults to 60. */
  dwellMs?: number;
  /** Scan steps allowed per selection. Defaults to 30. */
  scanBudget?: number;
  /** Upper bound on distinct states explored, so the search always ends. Defaults to 50. */
  maxStates?: number;
  log?: (line: string) => void;
};

export type KitRunResult = {
  dwellMs: number;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
  /** True when the state cap stopped the search before the queue emptied. */
  truncated: boolean;
};

export const DEFAULT_KIT_DWELL_MS = 60;
const SETTLE_MS = 30;

type Observed = { screen: string | undefined; snapshot: string; actionIds: string[] };

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function withDwell(url: string, dwellMs: number): string {
  const u = new URL(url);
  u.searchParams.set('dwell', String(dwellMs));
  return u.toString();
}

const selectorFor = (id: string): string => `[data-scan-action=${JSON.stringify(id)}]`;

async function observe(page: Page): Promise<Observed> {
  return (await page.evaluate(() => {
    const k = (window as unknown as { __knock: any }).__knock;
    const snap = k.snapshot();
    return {
      screen: k.screen as string | undefined,
      snapshot: JSON.stringify(snap === undefined ? null : snap),
      actionIds: (k.actions() as { id: string }[]).map((a) => a.id),
    };
  })) as Observed;
}

const toState = (o: Observed): KitState => ({ screen: o.screen, actionIds: o.actionIds });

async function closePage(page: Page): Promise<void> {
  try {
    await page.context().close();
  } catch {
    // already closed
  }
}

/** Replay `path` with switch selections on `page`. Returns the steps used, or null on failure. */
async function replaySwitch(page: Page, path: string[], scanBudget: number): Promise<number | null> {
  let steps = 0;
  for (const id of path) {
    const r = await switchSelectAction(page, id, scanBudget);
    steps += r.scanSteps;
    if (!r.ok) return null;
    await sleep(SETTLE_MS);
  }
  return steps;
}

async function replayOracle(page: Page, path: string[]): Promise<void> {
  for (const id of path) {
    await page.evaluate((i) => (window as unknown as { __knock: any }).__knock.run(i), id);
  }
}

export async function runKitMode(browser: Browser, baseUrl: string, opts: KitRunOptions = {}): Promise<KitRunResult> {
  const dwellMs = opts.dwellMs ?? DEFAULT_KIT_DWELL_MS;
  const scanBudget = opts.scanBudget ?? 30;
  const maxStates = opts.maxStates ?? 50;
  const log = opts.log ?? (() => {});
  const url = withDwell(baseUrl, dwellMs);

  const operations: OperationRecord[] = [];
  const edges: KitEdge[] = [];
  let worstScanSteps = 0;
  let truncated = false;

  const stepsFor = (path: string[]): SwitchStep[] => path.map((id) => ({ selector: selectorFor(id), key: ' ' }));

  const startPage = await freshPage(browser, url);
  let startState: KitState;
  try {
    startState = toState(await observe(startPage));
  } finally {
    await closePage(startPage);
  }
  const startKey = stateKey(startState);
  const frontier = createFrontier();
  frontier.offer(startState, []);

  for (let node = frontier.next(); node; node = frontier.next()) {
    for (const actionId of node.state.actionIds) {
      const fullPath = [...node.path, actionId];
      const opId = fullPath.join(' > ');
      const selector = selectorFor(actionId);
      const record = (cls: OperationRecord['class'], scanSteps: number): void => {
        if (scanSteps > worstScanSteps) worstScanSteps = scanSteps;
        operations.push({ id: opId, class: cls, selector, switchPath: stepsFor(fullPath), scanSteps });
        log(`${opId}\t${cls}\t${selector}\t${scanSteps}`);
      };

      // Switch run on a fresh page: replay the path, then select the action.
      let switchPage: Page | null = null;
      let switched: Observed | null = null;
      let scanSteps = 0;
      try {
        switchPage = await freshPage(browser, url);
        const pre = await replaySwitch(switchPage, node.path, scanBudget);
        if (pre === null) {
          record('FAIL-UNREACHABLE', 0);
          continue;
        }
        const sel = await switchSelectAction(switchPage, actionId, scanBudget);
        scanSteps = sel.scanSteps;
        if (!sel.ok) {
          record('FAIL-UNREACHABLE', scanSteps);
          continue;
        }
        await sleep(SETTLE_MS);
        switched = await observe(switchPage);
      } catch (err) {
        log(`${opId}: switch run error: ${(err as Error).message}`);
        record('FAIL-UNREACHABLE', scanSteps);
        continue;
      } finally {
        if (switchPage) await closePage(switchPage);
      }

      // Oracle run on another fresh page: same path, direct run().
      let oracle: Observed | null = null;
      let oraclePage: Page | null = null;
      try {
        oraclePage = await freshPage(browser, url);
        await replayOracle(oraclePage, fullPath);
        await sleep(SETTLE_MS);
        oracle = await observe(oraclePage);
      } catch (err) {
        log(`${opId}: oracle run error: ${(err as Error).message}`);
      } finally {
        if (oraclePage) await closePage(oraclePage);
      }

      const matches = oracle !== null && oracle.snapshot === switched.snapshot && oracle.screen === switched.screen;
      if (!matches) {
        log(
          `${opId}: mismatch switch=${JSON.stringify({ screen: switched.screen, snapshot: switched.snapshot })} ` +
            `oracle=${oracle ? JSON.stringify({ screen: oracle.screen, snapshot: oracle.snapshot }) : 'unavailable'}`,
        );
      }
      record(classifyKit(true, matches), scanSteps);

      // Record the edge and queue newly seen states (bounded).
      const next = toState(switched);
      const nextKey = stateKey(next);
      edges.push({ from: node.key, to: nextKey, selector, path: stepsFor(fullPath) });
      if (!frontier.visited().has(nextKey)) {
        if (frontier.visited().size >= maxStates) truncated = true;
        else frontier.offer(next, fullPath);
      }
    }
  }

  // States dropped by the cap have no edges and are not reported as traps.
  const traps = findTraps(edges, startKey);
  return { dwellMs, worstScanSteps, operations, traps, truncated };
}
