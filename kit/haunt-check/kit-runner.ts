// Kit-mode driver: breadth-first search over real app states using only
// switch selections, checking each action against a direct window.__knock.run oracle.
import type { Browser, Page } from 'playwright-core';
import { freshPage } from './browser.ts';
import { classifyKit } from './classify.ts';
import { createFrontier, findTraps, stateKey } from './kit-search.ts';
import type { KitEdge, KitState } from './kit-search.ts';
import { trackNavigation } from './nav.ts';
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
    await runOracle(page, id);
  }
}

const runOracle = (page: Page, id: string): Promise<unknown> =>
  page.evaluate((i) => (window as unknown as { __knock: any }).__knock.run(i), id);

/** How long to wait for a navigation that is known or expected to happen. */
const NAV_WAIT_MS = 2000;

/**
 * Oracle run on a fresh page: replay `path`, then run `actionId` directly.
 * An action that navigates ends in `destination` and no observation.
 */
async function oracleRun(
  browser: Browser,
  url: string,
  path: string[],
  actionId: string,
): Promise<{ observed: Observed | null; destination: string | null }> {
  const page = await freshPage(browser, url);
  try {
    await replayOracle(page, path);
    const nav = trackNavigation(page);
    try {
      await runOracle(page, actionId);
    } catch (err) {
      // A navigation destroys the context mid-evaluate; that is the exit, not an error.
      if ((await nav.wait(NAV_WAIT_MS)) === null) throw err;
    }
    await sleep(SETTLE_MS);
    const destination = nav.destination();
    if (destination !== null) return { observed: null, destination };
    try {
      return { observed: await observe(page), destination: null };
    } catch (err) {
      const late = await nav.wait(NAV_WAIT_MS);
      if (late === null) throw err;
      return { observed: null, destination: late };
    }
  } finally {
    await closePage(page);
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
      const record = (cls: OperationRecord['class'], scanSteps: number, destination?: string): void => {
        if (scanSteps > worstScanSteps) worstScanSteps = scanSteps;
        const rec: OperationRecord = { id: opId, class: cls, selector, switchPath: stepsFor(fullPath), scanSteps };
        if (destination !== undefined) rec.destination = destination;
        operations.push(rec);
        log(`${opId}\t${cls}\t${selector}\t${scanSteps}${destination !== undefined ? `\t-> ${destination}` : ''}`);
      };

      // Oracle run first, on a fresh page: same path, direct run(). It also says whether the action navigates.
      let oracle: Observed | null = null;
      let oracleDestination: string | null = null;
      try {
        const o = await oracleRun(browser, url, node.path, actionId);
        oracle = o.observed;
        oracleDestination = o.destination;
      } catch (err) {
        log(`${opId}: oracle run error: ${(err as Error).message}`);
      }

      // Switch run on another fresh page: replay the path, then select the action.
      let switchPage: Page | null = null;
      let switched: Observed | null = null;
      let switchDestination: string | null = null;
      let scanSteps = 0;
      try {
        switchPage = await freshPage(browser, url);
        const pre = await replaySwitch(switchPage, node.path, scanBudget);
        if (pre === null) {
          record('FAIL-UNREACHABLE', 0);
          continue;
        }
        const nav = trackNavigation(switchPage);
        const sel = await switchSelectAction(switchPage, actionId, scanBudget);
        scanSteps = sel.scanSteps;
        if (!sel.ok) {
          record('FAIL-UNREACHABLE', scanSteps);
          continue;
        }
        await sleep(SETTLE_MS);
        // When the oracle navigated, the switch must too: give the navigation time to start.
        switchDestination = nav.destination() ?? (oracleDestination !== null ? await nav.wait(NAV_WAIT_MS) : null);
        if (switchDestination === null) {
          try {
            switched = await observe(switchPage);
          } catch (err) {
            switchDestination = await nav.wait(NAV_WAIT_MS);
            if (switchDestination === null) throw err;
          }
        }
      } catch (err) {
        log(`${opId}: switch run error: ${(err as Error).message}`);
        record('FAIL-UNREACHABLE', scanSteps);
        continue;
      } finally {
        if (switchPage) await closePage(switchPage);
      }

      // The switch activated the action and the page left: an exit. Never explore beyond it.
      if (switchDestination !== null) {
        record(classifyKit(true, false, true), scanSteps, switchDestination);
        continue;
      }
      if (switched === null) {
        record('FAIL-UNREACHABLE', scanSteps);
        continue;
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
