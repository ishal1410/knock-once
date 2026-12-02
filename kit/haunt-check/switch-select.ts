import type { Page } from 'playwright-core';

export type SwitchSelectResult = { ok: boolean; scanSteps: number };

type Probe = { step: number; match: 'action' | 'row' | null; refractory: number; dwell: number };

const POLL_MS = 10;
// Margin after the refractory window so a press is never swallowed by it.
const REFRACTORY_MARGIN_MS = 10;
// Extra wall-clock time, so a page that never scans cannot hang the run.
const WALL_SLACK_MS = 2000;

// Reads the scan state in-page. `match` says whether the highlighted element is
// the action itself or the row (data-scan-group) that contains it.
function probeExpression(actionId: string): string {
  const id = JSON.stringify(actionId);
  return `(() => {
    const id = ${id};
    const q = new URLSearchParams(location.search);
    const num = (k, d) => { const v = q.get(k); return v !== null && /^\\d+$/.test(v) ? Number(v) : d; };
    const step = Number(document.body.dataset.scanStep || '0') || 0;
    const el = document.querySelector('[data-scan-active="true"]');
    let match = null;
    if (el) {
      if (el.getAttribute('data-scan-action') === id) match = 'action';
      else if (el.hasAttribute('data-scan-group')) {
        const target = [...document.querySelectorAll('[data-scan-action]')]
          .find((n) => n.getAttribute('data-scan-action') === id);
        if (target && el.contains(target)) match = 'row';
      }
    }
    return { step, match, refractory: num('refractory', 300), dwell: num('dwell', 1000) };
  })()`;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function switchSelectAction(
  page: Page,
  actionId: string,
  scanBudget: number
): Promise<SwitchSelectResult> {
  const expr = probeExpression(actionId);
  let probe = (await page.evaluate(expr)) as Probe;
  let lastStep = probe.step;
  let scanSteps = 0;
  let lastPressAt = -Infinity;
  const startedAt = Date.now();
  const wallLimit = (scanBudget + 2) * (probe.dwell + probe.refractory) + WALL_SLACK_MS;

  for (;;) {
    if (probe.match !== null && Date.now() - lastPressAt >= probe.refractory + REFRACTORY_MARGIN_MS) {
      const pressedOn = probe.match;
      lastPressAt = Date.now();
      await page.keyboard.press(' ');
      if (pressedOn === 'action') return { ok: true, scanSteps };
      // A row press descends to its items: the highlight changes, and the loop
      // keeps going until the action's own element is highlighted. A missed
      // press leaves the row highlighted and is retried on a later cycle.
    }

    await sleep(POLL_MS);
    try {
      probe = (await page.evaluate(expr)) as Probe;
    } catch {
      return { ok: false, scanSteps };
    }
    if (probe.step !== lastStep) {
      scanSteps += 1;
      lastStep = probe.step;
    }
    if (scanSteps > scanBudget || Date.now() - startedAt > wallLimit) {
      return { ok: false, scanSteps };
    }
  }
}
