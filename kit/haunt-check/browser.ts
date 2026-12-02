import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

export interface BrowserHandle {
  browser: Browser;
  close: () => Promise<void>;
}

/** Launch the installed Microsoft Edge (no browser download). */
export async function launchBrowser(headed: boolean): Promise<BrowserHandle> {
  const browser = await chromium.launch({ channel: 'msedge', headless: !headed });
  return {
    browser,
    close: async () => {
      await browser.close();
    },
  };
}

/** Open a new isolated context and page, navigated to `url`. */
export async function freshPage(browser: Browser, url: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  return page;
}
