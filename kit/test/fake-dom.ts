// Repository-local fake DOM for registry tests. No DOM package is used.
// Any member that is not implemented throws an error naming the missing feature.

type Listener = (e: any) => void;

export type FakeKeyEvent = {
  type: string;
  key: string;
  repeat: boolean;
  defaultPrevented: boolean;
  preventDefaultCalls: number;
  preventDefault: () => void;
};

// Property names that test runners and JS runtime probe on arbitrary objects.
const PROBES = new Set([
  'then', 'toJSON', 'asymmetricMatch', '$$typeof', 'nodeType', 'constructor',
  'inspect', 'nodeName', 'toString', 'valueOf', 'length', 'size', '_isMockFunction',
  'name', 'message', 'stack', 'prototype',
  '__knock', // window.__knock is read after the registry deletes it
]);

function guard<T extends object>(target: T, label: string): T {
  return new Proxy(target, {
    get(t, prop, receiver) {
      if (typeof prop === 'symbol' || prop in t || PROBES.has(prop)) {
        return Reflect.get(t, prop, receiver);
      }
      throw new Error(`fake-dom: unsupported feature ${label}.${prop}`);
    },
  });
}

function toAttrName(key: string): string {
  return 'data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
}

function toDatasetKey(attr: string): string {
  return attr.slice(5).replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

class Listeners {
  private map = new Map<string, Listener[]>();
  add(type: string, fn: Listener): void {
    if (type !== 'keydown') {
      throw new Error(`fake-dom: unsupported feature addEventListener('${type}')`);
    }
    const list = this.map.get(type) ?? [];
    if (!list.includes(fn)) list.push(fn);
    this.map.set(type, list);
  }
  remove(type: string, fn: Listener): void {
    if (type !== 'keydown') {
      throw new Error(`fake-dom: unsupported feature removeEventListener('${type}')`);
    }
    const list = this.map.get(type);
    if (!list) return;
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  dispatch(e: { type: string }): void {
    for (const fn of [...(this.map.get(e.type) ?? [])]) fn(e);
  }
  count(type: string): number {
    return this.map.get(type)?.length ?? 0;
  }
}

type Selector = { name: string; value: string | null };

function parseSelector(sel: string): Selector {
  const m = /^\[([a-zA-Z_:][\w:.-]*)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]$/.exec(sel.trim());
  if (!m) throw new Error(`fake-dom: unsupported feature selector '${sel}'`);
  return { name: m[1], value: m[2] ?? m[3] ?? m[4] ?? null };
}

export class FakeElement {
  readonly tagName: string;
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  readonly dataset: Record<string, string | undefined>;
  private readonly listeners = new Listeners();

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase();
    const attrs = this.attributes;
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get: (_t, prop) => (typeof prop === 'string' ? attrs.get(toAttrName(prop)) : undefined),
      set: (_t, prop, value) => {
        if (typeof prop === 'string') attrs.set(toAttrName(prop), String(value));
        return true;
      },
      deleteProperty: (_t, prop) => {
        if (typeof prop === 'string') attrs.delete(toAttrName(prop));
        return true;
      },
      has: (_t, prop) => typeof prop === 'string' && attrs.has(toAttrName(prop)),
      ownKeys: () => [...attrs.keys()].filter((k) => k.startsWith('data-')).map(toDatasetKey),
      getOwnPropertyDescriptor: (_t, prop) =>
        typeof prop === 'string' && attrs.has(toAttrName(prop))
          ? { value: attrs.get(toAttrName(prop)), writable: true, enumerable: true, configurable: true }
          : undefined,
    });
    return guard(this, 'HTMLElement');
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  appendChild(child: FakeElement): FakeElement {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child: FakeElement): FakeElement {
    const i = this.children.indexOf(child);
    if (i < 0) throw new Error('fake-dom: removeChild of a node that is not a child');
    this.children.splice(i, 1);
    child.parentNode = null;
    return child;
  }

  /** Descendants (not self) matching `[attr]`, `[attr="v"]`. Document order. */
  querySelectorAll(selector: string): FakeElement[] {
    const { name, value } = parseSelector(selector);
    const out: FakeElement[] = [];
    const walk = (el: FakeElement): void => {
      for (const c of el.children) {
        const v = c.attributes.get(name);
        if (v !== undefined && (value === null || v === value)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, fn: Listener): void {
    this.listeners.add(type, fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.remove(type, fn);
  }
  dispatchEvent(e: { type: string }): boolean {
    this.listeners.dispatch(e);
    return true;
  }
  listenerCount(type: string): number {
    return this.listeners.count(type);
  }
}

export type FakeDom = {
  document: any;
  window: any;
  body: FakeElement;
  /** Create a keydown event with a preventDefault counter. */
  keyEvent(key: string, repeat?: boolean): FakeKeyEvent;
  /** Dispatch a keydown on window and return the event. */
  pressKey(key: string, repeat?: boolean): FakeKeyEvent;
  /** Number of keydown listeners currently registered on window. */
  windowListenerCount(type?: string): number;
  /** Every element in the document with the given attribute (and value). */
  queryAll(selector: string): FakeElement[];
  setSearch(search: string): void;
  uninstall(): void;
};

/** Build a fake DOM and install it on globalThis. Call `uninstall()` in afterEach. */
export function installFakeDom(search = ''): FakeDom {
  const g = globalThis as any;
  const saved = {
    document: g.document,
    window: g.window,
    location: g.location,
    HTMLElement: g.HTMLElement,
  };

  const root = new FakeElement('html');
  const body = new FakeElement('body');
  root.appendChild(body);

  const location = guard({ search }, 'location');
  const winListeners = new Listeners();
  const windowObj: any = guard(
    {
      location,
      __knock: undefined as unknown,
      addEventListener: (t: string, fn: Listener) => winListeners.add(t, fn),
      removeEventListener: (t: string, fn: Listener) => winListeners.remove(t, fn),
      dispatchEvent: (e: { type: string }) => {
        winListeners.dispatch(e);
        return true;
      },
    },
    'window'
  );

  const document = guard(
    {
      body,
      documentElement: root,
      createElement: (tag: string) => new FakeElement(tag),
      querySelectorAll: (s: string) => root.querySelectorAll(s),
      querySelector: (s: string) => root.querySelector(s),
    },
    'document'
  );

  g.document = document;
  g.window = windowObj;
  g.location = location;
  g.HTMLElement = FakeElement;

  const keyEvent = (key: string, repeat = false): FakeKeyEvent => {
    const e: FakeKeyEvent = {
      type: 'keydown',
      key,
      repeat,
      defaultPrevented: false,
      preventDefaultCalls: 0,
      preventDefault() {
        e.preventDefaultCalls += 1;
        e.defaultPrevented = true;
      },
    };
    return e;
  };

  return {
    document,
    window: windowObj,
    body,
    keyEvent,
    pressKey(key, repeat = false) {
      const e = keyEvent(key, repeat);
      windowObj.dispatchEvent(e);
      return e;
    },
    windowListenerCount: (type = 'keydown') => winListeners.count(type),
    queryAll: (s) => root.querySelectorAll(s),
    setSearch(s) {
      (location as { search: string }).search = s;
    },
    uninstall() {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete g[k];
        else g[k] = v;
      }
    },
  };
}
