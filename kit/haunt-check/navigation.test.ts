import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchBrowser } from './browser.ts';
import type { BrowserHandle } from './browser.ts';
import { runPageMode } from './page-runner.ts';
import { startStaticServer } from './server.ts';

// Page mode against a fixture whose link-style action navigates to another page.
describe('navigation is an exit (page mode)', () => {
  let server: Awaited<ReturnType<typeof startStaticServer>>;
  let handle: BrowserHandle;

  beforeAll(async () => {
    server = await startStaticServer(resolve('fixtures/g1'));
    handle = await launchBrowser(false);
  }, 60_000);

  afterAll(async () => {
    await handle?.close().catch(() => {});
    await server?.stop().catch(() => {});
  });

  it('classifies the navigating link PASS with its destination and never explores the destination', async () => {
    const run = await runPageMode(handle.browser, server.url + 'nav.html', { dwellMs: 1000, budgetMs: 90_000 });

    const link = run.operations.find((o) => o.selector === '#away');
    expect(link?.class).toBe('PASS');
    expect(link?.destination).toBe(server.url + 'nav-away.html');

    const counter = run.operations.find((o) => o.selector === '#count');
    expect(counter?.class).toBe('PASS');
    expect(counter?.destination).toBeUndefined();

    // Nothing from the destination page was explored.
    expect(run.operations.some((o) => o.selector.includes('away-btn'))).toBe(false);
    expect(run.operations.every((o) => o.class === 'PASS')).toBe(true);
  }, 120_000);
});
