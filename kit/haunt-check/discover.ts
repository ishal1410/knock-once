import type { Page } from 'playwright-core';
import { isPointerOnlyStatic } from './classify.ts';
import type { OpKind } from './classify.ts';

export type DiscoveredOp = {
  id: string;
  selector: string;
  kind: OpKind;
  /** Static rule: pointer/mouse/touch listeners only, no key listener on it or above, not natively keyboard-operable. */
  staticPointerOnly?: boolean;
};

const KEYBOARD_NATIVE = /^(a|button|input|select|textarea|summary|option|label)$/;

type NodeInfo = {
  parent: number; // index of parent element in the node list, -1 for none
  visible: boolean;
  tag: string;
  draggable: boolean;
  role: string;
  interactive: boolean; // natively interactive, role/tabindex, or topmost cursor:pointer
  selector: string;
};

const DRAG_TYPES = new Set(['dragstart', 'drag', 'dragover', 'dragenter', 'drop', 'dragend']);
const HOVER_TYPES = new Set(['mouseenter', 'mouseover', 'pointerenter', 'pointerover']);
const CLICK_TYPES = new Set(['click', 'dblclick', 'mousedown', 'mouseup', 'touchstart', 'touchend']);
const POINTER_TYPES = new Set([
  'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'touchstart', 'touchend', 'click',
]);

/** Evaluates in the page: every visible element plus all of its ancestor elements, in document order. */
const COLLECT_EXPRESSION = `(() => {
  const isVisible = (el) => {
    if (el.closest('script,style,head,noscript,template')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
  };
  const set = new Set();
  for (const el of document.querySelectorAll('*')) {
    if (!isVisible(el)) continue;
    for (let n = el; n && !set.has(n); n = n.parentElement) set.add(n);
  }
  return Array.from(set);
})()`;

/** callFunctionOn body with this = array of elements; returns NodeInfo[] by value. */
const INFO_FUNCTION = `function () {
  const els = this;
  const index = new Map();
  els.forEach((el, i) => index.set(el, i));
  const isVisible = (el) => {
    if (el.closest('script,style,head,noscript,template')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none';
  };
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, '\\\\$&'));
  const selectorOf = (el) => {
    if (el.id && document.querySelectorAll('#' + esc(el.id)).length === 1) return '#' + esc(el.id);
    const parts = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n === document.documentElement) { parts.unshift('html'); break; }
      if (n.id && document.querySelectorAll('#' + esc(n.id)).length === 1) { parts.unshift('#' + esc(n.id)); break; }
      let nth = 1;
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) nth++;
      parts.unshift(n.tagName.toLowerCase() + ':nth-of-type(' + nth + ')');
    }
    return parts.join(' > ');
  };
  const nativeInteractive = /^(a|button|input|select|textarea|summary|label|option)$/;
  const interactiveRoles = /^(button|link|checkbox|radio|switch|tab|menuitem|option|slider|textbox|combobox)$/;
  return els.map((el) => {
    const parent = el.parentElement ? (index.has(el.parentElement) ? index.get(el.parentElement) : -1) : -1;
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || '';
    const pointerCursor = (e) => getComputedStyle(e).cursor === 'pointer';
    const topPointer = pointerCursor(el) && !(el.parentElement && pointerCursor(el.parentElement));
    return {
      parent,
      visible: isVisible(el),
      tag,
      draggable: el.draggable === true && el.getAttribute('draggable') === 'true',
      role,
      interactive: nativeInteractive.test(tag) || interactiveRoles.test(role) || el.hasAttribute('tabindex') || topPointer,
      selector: selectorOf(el),
    };
  });
}`;

type Listener = { type: string };

export async function discoverOperations(page: Page): Promise<DiscoveredOp[]> {
  const session = await page.context().newCDPSession(page);
  try {
    const arr = await session.send('Runtime.evaluate', { expression: COLLECT_EXPRESSION, returnByValue: false });
    const arrayId = arr.result.objectId;
    if (!arrayId) return [];

    const infoRes = await session.send('Runtime.callFunctionOn', {
      objectId: arrayId,
      functionDeclaration: INFO_FUNCTION,
      returnByValue: true,
    });
    const infos = (infoRes.result.value ?? []) as NodeInfo[];

    // objectIds of the array's elements, by index.
    const props = await session.send('Runtime.getProperties', { objectId: arrayId, ownProperties: true });
    const elementIds = new Map<number, string>();
    for (const p of props.result) {
      if (/^\d+$/.test(p.name) && p.value?.objectId) elementIds.set(Number(p.name), p.value.objectId);
    }

    const listenerTypes = async (objectId: string | undefined): Promise<Set<string>> => {
      if (!objectId) return new Set();
      const res = await session.send('DOMDebugger.getEventListeners', { objectId });
      return new Set((res.listeners as Listener[]).map((l) => l.type));
    };

    const own: Set<string>[] = [];
    for (let i = 0; i < infos.length; i++) own.push(await listenerTypes(elementIds.get(i)));

    // document and window listeners apply to everything underneath.
    const docRes = await session.send('Runtime.evaluate', { expression: 'document', returnByValue: false });
    const winRes = await session.send('Runtime.evaluate', { expression: 'window', returnByValue: false });
    const root = new Set<string>([
      ...(await listenerTypes(docRes.result.objectId)),
      ...(await listenerTypes(winRes.result.objectId)),
    ]);

    // Listener types inherited from ancestors (and document/window), per element.
    const inherited: (Set<string> | undefined)[] = new Array(infos.length);
    const inheritedOf = (i: number): Set<string> => {
      const cached = inherited[i];
      if (cached) return cached;
      const p = infos[i].parent;
      const s = new Set<string>(root);
      if (p >= 0) {
        for (const t of own[p]) s.add(t);
        for (const t of inheritedOf(p)) s.add(t);
      }
      inherited[i] = s;
      return s;
    };

    const ops: DiscoveredOp[] = [];
    const seen = new Set<string>();
    let staticFlag = false;
    const add = (selector: string, kind: OpKind): void => {
      const id = `${kind}:${selector}`;
      if (seen.has(id)) return;
      seen.add(id);
      ops.push({ id, selector, kind, staticPointerOnly: staticFlag });
    };
    const has = (set: Set<string>, group: Set<string>): boolean => {
      for (const t of set) if (group.has(t)) return true;
      return false;
    };

    for (let i = 0; i < infos.length; i++) {
      const info = infos[i];
      if (!info.visible) continue;
      const mine = own[i];
      const up = inheritedOf(i);
      staticFlag = isPointerOnlyStatic([...mine, ...up], KEYBOARD_NATIVE.test(info.tag));

      if (info.role === 'slider') add(info.selector, 'slider');

      // drag: draggable attribute, own drag listeners, or delegated drag listeners on a draggable element.
      if (info.draggable || has(mine, DRAG_TYPES)) add(info.selector, 'drag');

      if (info.tag === 'canvas' && (has(mine, POINTER_TYPES) || has(up, POINTER_TYPES))) {
        add(info.selector, 'pointer');
      }

      // hover: own listeners anywhere; delegated ones only on interactive elements.
      if (has(mine, HOVER_TYPES) || (info.interactive && has(up, HOVER_TYPES))) add(info.selector, 'hover');

      if (info.tag !== 'canvas' && info.role !== 'slider') {
        if (has(mine, CLICK_TYPES) || (info.interactive && has(up, CLICK_TYPES))) add(info.selector, 'click');
      }
    }
    return ops;
  } finally {
    await session.detach().catch(() => undefined);
  }
}
