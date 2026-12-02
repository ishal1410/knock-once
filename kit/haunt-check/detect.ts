import type { Page } from 'playwright-core';

const DETECT_TIMEOUT_MS = 3000;
const POLL_INTERVAL_MS = 100;

async function hasKnock(page: Page): Promise<boolean> {
  try {
    return await page.evaluate('Boolean(window.__knock)') as boolean;
  } catch {
    // Navigation or context teardown mid-poll: treat as not present yet.
    return false;
  }
}

export async function detectMode(page: Page): Promise<'kit' | 'page'> {
  const deadline = Date.now() + DETECT_TIMEOUT_MS;
  for (;;) {
    if (await hasKnock(page)) return 'kit';
    if (Date.now() >= deadline) return 'page';
    await new Promise<void>((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}
