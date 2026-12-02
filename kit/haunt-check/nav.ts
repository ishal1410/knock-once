// Detects that a page left for another URL, so the walkers can treat it as an exit.
import type { Frame, Page } from 'playwright-core';
import { exitDestination } from './kit-search.ts';

export type NavTracker = {
  /** The URL the page navigated to since tracking began, or null while it is still on its page. */
  destination(): string | null;
  /** Wait up to `ms` for a navigation; resolves as soon as one is seen. */
  wait(ms: number): Promise<string | null>;
};

const POLL_MS = 20;

export function trackNavigation(page: Page): NavTracker {
  const start = page.url();
  let seen: string | null = null;
  page.on('framenavigated', (frame: Frame) => {
    if (frame !== page.mainFrame()) return;
    const d = exitDestination(start, frame.url());
    if (d !== null && seen === null) seen = d;
  });
  const destination = (): string | null => seen ?? exitDestination(start, page.url());
  return {
    destination,
    async wait(ms) {
      const until = Date.now() + ms;
      for (;;) {
        const d = destination();
        if (d !== null || Date.now() >= until) return d;
        await new Promise<void>((r) => setTimeout(r, POLL_MS));
      }
    },
  };
}
