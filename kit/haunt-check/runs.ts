import type { Page } from 'playwright-core';
import type { StateDigest } from './classify.ts';
import type { DiscoveredOp } from './discover.ts';
import type { SwitchStep, Trap } from './report.ts';
import { trackNavigation } from './nav.ts';

// In-page code is passed as strings so this file needs no DOM typings.

const SELECTOR_FN = `(el) => {
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\\\$&'));
  const parts = [];
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (n === document.documentElement) { parts.unshift('html'); break; }
    if (n.id && document.querySelectorAll('#' + esc(n.id)).length === 1) { parts.unshift('#' + esc(n.id)); break; }
    let nth = 1;
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) nth++;
    parts.unshift(n.tagName.toLowerCase() + ':nth-of-type(' + nth + ')');
  }
  return parts.join(' > ');
}`;

const DIGEST_EXPRESSION = `(() => {
  const aria = {};
  const classes = [];
  let i = 0;
  for (const el of document.querySelectorAll('*')) {
    i++;
    for (const a of el.attributes) if (a.name.startsWith('aria-')) aria[i + ':' + a.name] = a.value;
    const c = el.getAttribute('class');
    if (c) classes.push(c);
  }
  return {
    htmlLength: document.documentElement.outerHTML.length,
    ariaValues: aria,
    classNames: classes.join('|'),
    text: document.body ? document.body.innerText : '',
  };
})()`;

/** Snapshot the observable page state. */
export async function digestPage(page: Page): Promise<StateDigest> {
  return (await page.evaluate(DIGEST_EXPRESSION)) as StateDigest;
}

type Point = { x: number; y: number };

async function centerOf(page: Page, selector: string): Promise<Point | null> {
  const box = await page.locator(selector).first().boundingBox();
  return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
}

/** Best-effort drop point: next sibling of the element or of its parent, else offset to the right. */
async function dropPoint(page: Page, selector: string, from: Point): Promise<Point> {
  const p = (await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const t = el.nextElementSibling || (el.parentElement && el.parentElement.nextElementSibling) || el.parentElement;
    if (!t) return null;
    const r = t.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`)) as Point | null;
  return p ?? { x: from.x + 120, y: from.y };
}

async function htmlDrag(page: Page, selector: string): Promise<void> {
  const from = await centerOf(page, selector);
  if (!from) return;
  const to = await dropPoint(page, selector, from);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  // Synthetic fallback when the real mouse sequence did not start an HTML5 drag.
  await page.evaluate(`(() => {
    const src = document.querySelector(${JSON.stringify(selector)});
    if (!src) return;
    const t = src.nextElementSibling || (src.parentElement && src.parentElement.nextElementSibling) || src.parentElement;
    if (!t) return;
    const dt = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    fire(src, 'dragstart'); fire(t, 'dragenter'); fire(t, 'dragover'); fire(t, 'drop'); fire(src, 'dragend');
  })()`);
}

/** Operate `op` with the mouse only, from a fresh page. Returns the resulting digest. */
export async function pointerRun(page: Page, op: DiscoveredOp): Promise<StateDigest> {
  switch (op.kind) {
    case 'hover':
      await page.hover(op.selector);
      break;
    case 'drag':
      await htmlDrag(page, op.selector);
      break;
    case 'pointer':
    case 'slider': {
      const c = await centerOf(page, op.selector);
      if (c) {
        await page.mouse.move(c.x, c.y);
        await page.mouse.down();
        await page.mouse.up();
      }
      break;
    }
    default:
      await page.click(op.selector);
  }
  return digestPage(page);
}

const ACTIVE_SELECTOR_EXPRESSION = `(() => {
  const a = document.activeElement;
  if (!a || a === document.body || a === document.documentElement) return null;
  return (${SELECTOR_FN})(a);
})()`;

const FOCUSABLE_COUNT_EXPRESSION = `(() => {
  const q = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable="true"]';
  let n = 0;
  for (const el of document.querySelectorAll(q)) {
    if (el.disabled || el.tabIndex < 0) continue;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none') n++;
  }
  return n;
})()`;

const TARGET_FOCUSED_FN = (selector: string): string => `(() => {
  const t = document.querySelector(${JSON.stringify(selector)});
  const a = document.activeElement;
  return !!(t && a && a !== document.body && t === a);
})()`;

/**
 * Operate `op` using only Tab to advance and Enter/Space to select.
 * Never presses arrows, Home or End. `tabCount` is the number of Tab presses made.
 */
export async function switchRun(
  page: Page,
  op: DiscoveredOp,
): Promise<{
  digest: StateDigest;
  switchPath: SwitchStep[];
  tabCount: number;
  reached: boolean;
  /** Destination URL when Enter or Space navigated the page to another URL (an exit), else null. */
  navigated: string | null;
}> {
  const switchPath: SwitchStep[] = [];
  const count = (await page.evaluate(FOCUSABLE_COUNT_EXPRESSION)) as number;
  const limit = count + 2;
  let tabCount = 0;
  let focused = (await page.evaluate(TARGET_FOCUSED_FN(op.selector))) as boolean;
  while (!focused && tabCount < limit) {
    await page.keyboard.press('Tab');
    tabCount++;
    const sel = (await page.evaluate(ACTIVE_SELECTOR_EXPRESSION)) as string | null;
    switchPath.push({ selector: sel ?? 'body', key: 'Tab' });
    focused = (await page.evaluate(TARGET_FOCUSED_FN(op.selector))) as boolean;
  }
  if (!focused) return { digest: await digestPage(page), switchPath, tabCount, reached: false, navigated: null };

  const before = await digestPage(page);
  const active = ((await page.evaluate(ACTIVE_SELECTOR_EXPRESSION)) as string | null) ?? op.selector;
  const nav = trackNavigation(page);
  for (const key of ['Enter', ' ']) {
    await page.keyboard.press(key);
    switchPath.push({ selector: active, key });
    let after: StateDigest;
    try {
      after = await digestPage(page);
    } catch (err) {
      // The context is destroyed by a navigation: that is an exit, not an error.
      const dest = await nav.wait(NAV_WAIT_MS);
      if (dest === null) throw err;
      return { digest: before, switchPath, tabCount, reached: true, navigated: dest };
    }
    const left = nav.destination();
    if (left !== null) return { digest: before, switchPath, tabCount, reached: true, navigated: left };
    if (JSON.stringify(after) !== JSON.stringify(before)) {
      return { digest: after, switchPath, tabCount, reached: true, navigated: null };
    }
    // No visible effect yet: a navigation may still be committing.
    const late = await nav.wait(NAV_GRACE_MS);
    if (late !== null) return { digest: before, switchPath, tabCount, reached: true, navigated: late };
  }
  return { digest: before, switchPath, tabCount, reached: true, navigated: null };
}

/** How long to wait for a navigation known to be under way. */
const NAV_WAIT_MS = 2000;
/** How long to wait for a navigation after a key had no visible effect. */
const NAV_GRACE_MS = 150;

/**
 * Operate `op` with the mouse and report whether the page left for another URL.
 * Returns null when the click itself failed and no navigation happened.
 */
export async function pointerRunNav(
  page: Page,
  op: DiscoveredOp,
): Promise<{ after: StateDigest | null; navigated: string | null } | null> {
  const nav = trackNavigation(page);
  let after: StateDigest | null = null;
  try {
    after = await pointerRun(page, op);
  } catch (err) {
    const dest = await nav.wait(NAV_WAIT_MS);
    if (dest === null) return null;
    return { after: null, navigated: dest };
  }
  const left = nav.destination() ?? (await nav.wait(NAV_GRACE_MS));
  return { after, navigated: left };
}

/** Extra-keys run that survives the page leaving: a navigation counts as a change (`navigated`). */
export async function extraKeysRunNav(
  page: Page,
  op: DiscoveredOp,
): Promise<{ before: StateDigest; after: StateDigest; navigated: string | null }> {
  const nav = trackNavigation(page);
  const before = await digestPage(page);
  try {
    const r = await extraKeysRun(page, op);
    return { ...r, navigated: nav.destination() };
  } catch (err) {
    const dest = await nav.wait(NAV_WAIT_MS);
    if (dest === null) throw err;
    return { before, after: before, navigated: dest };
  }
}

/**
 * True when `op` can be operated now: present, enabled, not inert, visible, and
 * the topmost element at its center (after scrolling it into view).
 */
export async function isLive(page: Page, op: DiscoveredOp): Promise<boolean> {
  return (await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(op.selector)});
    if (!el) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert]')) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return false;
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!t && (t === el || el.contains(t));
  })()`)) as boolean;
}

/**
 * Extra-keys run: focus the element without the pointer, then press arrows, Home and End.
 * Returns digests before and after so the caller can tell whether those keys changed state.
 */
export async function extraKeysRun(
  page: Page,
  op: DiscoveredOp,
): Promise<{ before: StateDigest; after: StateDigest }> {
  const before = await digestPage(page);
  await page.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(op.selector)});
    if (el && el.focus) el.focus();
  })()`);
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) {
    await page.keyboard.press(key);
  }
  return { before, after: await digestPage(page) };
}

/**
 * Press Tab up to focusableCount + 2 times. Returns a Trap if focus revisits an
 * element before every focusable element was seen (focus is stuck in a cycle).
 */
export async function tabCycleCheck(page: Page): Promise<Trap | null> {
  const count = (await page.evaluate(FOCUSABLE_COUNT_EXPRESSION)) as number;
  if (count === 0) return null;
  const switchPath: SwitchStep[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < count + 2; i++) {
    await page.keyboard.press('Tab');
    const sel = (await page.evaluate(ACTIVE_SELECTOR_EXPRESSION)) as string | null;
    switchPath.push({ selector: sel ?? 'body', key: 'Tab' });
    if (sel === null) return null; // focus left the document, so it can leave
    if (seen.has(sel)) {
      if (seen.size < count) return { selector: sel, switchPath };
      return null;
    }
    seen.add(sel);
  }
  return null;
}
