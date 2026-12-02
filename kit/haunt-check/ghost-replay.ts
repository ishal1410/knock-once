import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import type { Report, SwitchStep } from './report.ts';

const GHOST_PATH = fileURLToPath(new URL('../ghost/ghost.js', import.meta.url));

/**
 * Replay the first failure in `report` as a visible one-switch walkthrough.
 *
 * `page` must be the target page loaded in the headed browser (the one the
 * user is watching), not one of the fresh pages used for the checks.
 *
 * The first operation whose class is a FAIL-* is replayed; if every operation
 * passed, the first trap is replayed. When nothing failed, a message is
 * printed and nothing is injected. Returns true when a replay ran.
 */
export async function ghostReplayFirstFailure(page: Page, report: Report): Promise<boolean> {
  const failedOp = report.operations.find((op) => op.class !== 'PASS' && op.class !== 'INCONCLUSIVE');
  const trap = failedOp ? undefined : report.traps[0];
  const switchPath: SwitchStep[] | undefined = failedOp ? failedOp.switchPath : trap?.switchPath;
  const selector: string | undefined = failedOp ? failedOp.selector : trap?.selector;

  if (switchPath === undefined || selector === undefined) {
    console.log('haunt-check: nothing failed, skipping ghost replay.');
    return false;
  }

  await page.addScriptTag({ path: GHOST_PATH });
  await page.evaluate(
    ([path, sel]) =>
      (
        window as unknown as {
          knockGhost: { replay(p: unknown, s: string): Promise<unknown> };
        }
      ).knockGhost.replay(path, sel),
    [switchPath, selector] as [SwitchStep[], string],
  );
  return true;
}
