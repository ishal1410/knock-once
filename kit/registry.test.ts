import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fc from 'fast-check';
import { mountScanner } from './registry.ts';
import type { ScanAction, ScanRow } from './registry.ts';
import { installFakeDom } from './test/fake-dom.ts';
import type { FakeDom } from './test/fake-dom.ts';

let dom: FakeDom;

beforeEach(() => {
  vi.useFakeTimers();
  dom = installFakeDom();
});

afterEach(() => {
  dom.uninstall();
  vi.useRealTimers();
});

let uid = 0;

/** Build rows of attached fake elements; `shape[i]` is the item count of row i. */
function buildRows(shape: number[]): { rows: ScanRow[]; itemCount: number } {
  const rows: ScanRow[] = shape.map((count) => {
    const rowId = `row${uid++}`;
    const element = dom.document.createElement('div');
    dom.body.appendChild(element);
    const items: ScanAction[] = [];
    for (let i = 0; i < count; i++) {
      const id = `act${uid++}`;
      const el = dom.document.createElement('button');
      element.appendChild(el);
      items.push({ id, label: id, element: el, run: () => {} });
    }
    return { id: rowId, element, items };
  });
  return { rows, itemCount: shape.reduce((a, b) => a + b, 0) };
}

const shapeArb = fc.array(fc.integer({ min: 0, max: 4 }), { maxLength: 5 });

describe('registry', () => {
  // Feature: scan-kit, Property 23: setRows always leaves exactly one active element, or none for an empty registry
  it('Property 23: setRows leaves exactly one active element, or none when empty. Validates: Requirements 10.3, 10.8', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('linear' as const, 'row-column' as const),
        shapeArb,
        fc.array(shapeArb, { minLength: 1, maxLength: 4 }),
        fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 4 }),
        (mode, initialShape, shapes, ticksBetween) => {
          const initial = buildRows(initialShape);
          const scanner = mountScanner({ mode, rows: initial.rows });
          try {
            const check = (itemCount: number): void => {
              const active = dom.queryAll('[data-scan-active="true"]');
              expect(active.length).toBe(itemCount > 0 ? 1 : 0);
            };
            check(initial.itemCount);
            shapes.forEach((shape, i) => {
              const next = buildRows(shape);
              expect(() => scanner.setRows(next.rows)).not.toThrow();
              check(next.itemCount);
              // The tick interval keeps running, and the invariant holds after it.
              vi.advanceTimersByTime(1100 * (ticksBetween[i] ?? 0));
              check(next.itemCount);
            });
          } finally {
            scanner.destroy();
          }
          expect(dom.queryAll('[data-scan-active="true"]').length).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});

// ---- Unit tests (task 6.4) ----

type Spec = { rowId: string; items: { id: string; run: () => void }[] }[];

function rowsFrom(spec: Spec): ScanRow[] {
  return spec.map((r) => {
    const element = dom.document.createElement('div');
    dom.body.appendChild(element);
    const items: ScanAction[] = r.items.map((it) => {
      const el = dom.document.createElement('button');
      element.appendChild(el);
      return { id: it.id, label: `label-${it.id}`, element: el, run: it.run };
    });
    return { id: r.rowId, element, items };
  });
}

const pulses = (): number => dom.queryAll('[data-scan-pulse="true"]').length;
const activeEls = () => dom.queryAll('[data-scan-active="true"]');
const knock = (): any => (dom.window as any).__knock;

describe('registry unit tests', () => {
  it('walks through mount, one tick, one press, refractory press and destroy', () => {
    const runA = vi.fn();
    const runB = vi.fn();
    const rows = rowsFrom([{ rowId: 'r1', items: [{ id: 'a', run: runA }, { id: 'b', run: runB }] }]);
    const stray = dom.document.createElement('span');
    dom.body.appendChild(stray);
    const [rowEl] = [rows[0].element];
    const [elA, elB] = rows[0].items.map((i) => i.element);

    const scanner = mountScanner({ mode: 'linear', rows });

    // Attribute placement.
    expect(rowEl.getAttribute('data-scan-group')).toBe('r1');
    expect(elA.getAttribute('data-scan-action')).toBe('a');
    expect(elB.getAttribute('data-scan-action')).toBe('b');
    expect(stray.hasAttribute('data-scan-action')).toBe(false);
    expect(stray.hasAttribute('data-scan-group')).toBe(false);
    expect(activeEls()).toEqual([elA]);
    expect(dom.body.dataset.scanStep).toBe('0');

    // One tick after the default 1000 ms dwell.
    vi.advanceTimersByTime(1000);
    expect(activeEls()).toEqual([elB]);
    expect(dom.body.dataset.scanStep).toBe('1');

    // One press selects the highlighted item, shows one Rap_Pulse, runs once.
    const e = dom.pressKey(' ');
    expect(e.preventDefaultCalls).toBe(1);
    expect(runB).toHaveBeenCalledTimes(1);
    expect(runA).not.toHaveBeenCalled();
    expect(elB.getAttribute('data-scan-pulse')).toBe('true');
    expect(pulses()).toBe(1);
    expect(activeEls()).toEqual([elA]); // scanning resumes at the first node
    const stepAfter = dom.body.dataset.scanStep;

    // Let the pulse expire, then press inside the 300 ms refractory window.
    vi.advanceTimersByTime(100);
    expect(pulses()).toBe(0);
    dom.pressKey('Enter');
    expect(pulses()).toBe(0);
    expect(runA).not.toHaveBeenCalled();
    expect(runB).toHaveBeenCalledTimes(1);
    expect(activeEls()).toEqual([elA]);
    expect(dom.body.dataset.scanStep).toBe(stepAfter);

    scanner.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(dom.windowListenerCount()).toBe(0);
    expect(knock()).toBeUndefined();
    expect(dom.queryAll('[data-scan-action]').length).toBe(0);
    expect(dom.queryAll('[data-scan-group]').length).toBe(0);
    expect(activeEls().length).toBe(0);
    expect(dom.body.dataset.scanStep).toBeUndefined();
    const after = dom.pressKey('Enter');
    expect(after.preventDefaultCalls).toBe(0);
    expect(runB).toHaveBeenCalledTimes(1);
  });

  it('a row press shows a Rap_Pulse and does not call run()', () => {
    const run = vi.fn();
    const rows = rowsFrom([{ rowId: 'r1', items: [{ id: 'a', run }] }]);
    const scanner = mountScanner({ mode: 'row-column', rows });
    dom.pressKey('Enter');
    expect(run).not.toHaveBeenCalled();
    expect(pulses()).toBe(1);
    expect(rows[0].element.getAttribute('data-scan-pulse')).toBe('true');
    expect(activeEls()).toEqual([rows[0].items[0].element]);
    scanner.destroy();
  });

  it('window.__knock.run("missing") throws with the id and calls no run()', () => {
    const run = vi.fn();
    const scanner = mountScanner({ mode: 'linear', rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run }] }]) });
    expect(() => knock().run('missing')).toThrowError(/missing/);
    expect(() => knock().run('we"ird id[0]')).toThrowError(/we"ird id\[0\]/);
    expect(run).not.toHaveBeenCalled();
    scanner.destroy();
  });

  it('run(id) fires synchronously, once, without a press or highlight', () => {
    const runA = vi.fn();
    const runB = vi.fn();
    const scanner = mountScanner({
      mode: 'linear',
      rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run: runA }, { id: 'b', run: runB }] }]),
    });
    expect(knock().active).toBe('a');
    knock().run('b');
    expect(runB).toHaveBeenCalledTimes(1);
    expect(runA).not.toHaveBeenCalled();
    expect(knock().active).toBe('a');
    expect(knock().step).toBe(0);
    scanner.destroy();
  });

  it('actions() lists every action, or is empty with none', () => {
    const empty = mountScanner({ mode: 'linear', rows: [] });
    expect(knock().actions()).toEqual([]);
    empty.destroy();

    const scanner = mountScanner({
      mode: 'row-column',
      rows: rowsFrom([
        { rowId: 'r1', items: [{ id: 'a', run: () => {} }, { id: 'b', run: () => {} }] },
        { rowId: 'r2', items: [{ id: 'c', run: () => {} }] },
      ]),
    });
    expect(knock().actions()).toEqual([
      { id: 'a', label: 'label-a' },
      { id: 'b', label: 'label-b' },
      { id: 'c', label: 'label-c' },
    ]);
    scanner.destroy();
  });

  it('active and step read from the DOM, and snapshot/screen pass through', () => {
    const scanner = mountScanner({
      mode: 'row-column',
      screen: 'home',
      snapshot: () => ({ n: 1 }),
      rows: rowsFrom([
        { rowId: 'r1', items: [{ id: 'a', run: () => {} }] },
        { rowId: 'r2', items: [{ id: 'b', run: () => {} }] },
      ]),
    });
    const check = (): void => {
      const el = activeEls()[0];
      expect(knock().active).toBe(el.getAttribute('data-scan-action') ?? el.getAttribute('data-scan-group'));
      expect(knock().step).toBe(Number(dom.body.dataset.scanStep));
    };
    check();
    expect(knock().active).toBe('r1');
    vi.advanceTimersByTime(1000);
    check();
    expect(knock().active).toBe('r2');
    expect(knock().step).toBe(1);
    dom.pressKey(' ');
    check();
    expect(knock().active).toBe('b');
    expect(knock().screen).toBe('home');
    expect(knock().snapshot()).toEqual({ n: 1 });
    scanner.destroy();
  });

  it('active is null and step is 0 with nothing registered', () => {
    const scanner = mountScanner({ mode: 'linear', rows: [] });
    expect(knock().active).toBeNull();
    expect(knock().step).toBe(0);
    expect(knock().screen).toBeUndefined();
    scanner.destroy();
  });

  it('?dwell=abc&refractory=-1 falls back to 1000 ms dwell and 300 ms refractory', () => {
    dom.setSearch('?dwell=abc&refractory=-1');
    const run = vi.fn();
    const scanner = mountScanner({
      mode: 'linear',
      rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run }, { id: 'b', run }] }]),
    });
    vi.advanceTimersByTime(950);
    expect(knock().step).toBe(0);
    vi.advanceTimersByTime(50);
    expect(knock().step).toBe(1);

    dom.pressKey(' ');
    vi.advanceTimersByTime(250);
    dom.pressKey(' ');
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(50);
    dom.pressKey(' ');
    expect(run).toHaveBeenCalledTimes(2);
    scanner.destroy();
  });

  it('?dwell=250&refractory= uses dwell 250 and the default 300 ms refractory', () => {
    dom.setSearch('?dwell=250&refractory=');
    const run = vi.fn();
    const scanner = mountScanner({
      mode: 'linear',
      rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run }, { id: 'b', run }] }]),
    });
    vi.advanceTimersByTime(200);
    expect(knock().step).toBe(0);
    vi.advanceTimersByTime(50);
    expect(knock().step).toBe(1);

    dom.pressKey('Enter');
    vi.advanceTimersByTime(250);
    dom.pressKey('Enter');
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(50);
    dom.pressKey('Enter');
    expect(run).toHaveBeenCalledTimes(2);
    scanner.destroy();
  });

  it('valid ?dwell and ?refractory values are honoured', () => {
    dom.setSearch('?dwell=100&refractory=0');
    const run = vi.fn();
    const scanner = mountScanner({
      mode: 'linear',
      rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run }, { id: 'b', run }] }]),
    });
    vi.advanceTimersByTime(100);
    expect(knock().step).toBe(1);
    dom.pressKey(' ');
    dom.pressKey(' ');
    expect(run).toHaveBeenCalledTimes(2);
    scanner.destroy();
  });

  it('destroy() twice does not throw', () => {
    const scanner = mountScanner({
      mode: 'linear',
      rows: rowsFrom([{ rowId: 'r', items: [{ id: 'a', run: () => {} }] }]),
    });
    scanner.destroy();
    expect(() => scanner.destroy()).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    expect(dom.windowListenerCount()).toBe(0);
  });

  it('re-mounting leaves one interval, one listener and the new API', () => {
    const run1 = vi.fn();
    const run2 = vi.fn();
    const rows1 = rowsFrom([{ rowId: 'r1', items: [{ id: 'a', run: run1 }] }]);
    const rows2 = rowsFrom([{ rowId: 'r2', items: [{ id: 'b', run: run2 }] }]);
    mountScanner({ mode: 'linear', rows: rows1, screen: 'one' });
    const second = mountScanner({ mode: 'linear', rows: rows2, screen: 'two' });
    expect(vi.getTimerCount()).toBe(1);
    expect(dom.windowListenerCount()).toBe(1);
    expect(knock().screen).toBe('two');
    expect(rows1[0].element.hasAttribute('data-scan-group')).toBe(false);
    expect(rows1[0].items[0].element.hasAttribute('data-scan-active')).toBe(false);
    dom.pressKey(' ');
    expect(run1).not.toHaveBeenCalled();
    expect(run2).toHaveBeenCalledTimes(1);
    second.destroy();
    expect(vi.getTimerCount()).toBe(0);
    expect(dom.windowListenerCount()).toBe(0);
  });

  it('setRows removes attributes from dropped elements and registers the new ones', () => {
    const oldRows = rowsFrom([{ rowId: 'r1', items: [{ id: 'a', run: () => {} }] }]);
    const newRows = rowsFrom([{ rowId: 'r2', items: [{ id: 'b', run: () => {} }] }]);
    const scanner = mountScanner({ mode: 'row-column', rows: oldRows });
    scanner.setRows(newRows);
    expect(oldRows[0].element.hasAttribute('data-scan-group')).toBe(false);
    expect(oldRows[0].items[0].element.hasAttribute('data-scan-action')).toBe(false);
    expect(newRows[0].element.getAttribute('data-scan-group')).toBe('r2');
    expect(newRows[0].items[0].element.getAttribute('data-scan-action')).toBe('b');
    expect(activeEls()).toEqual([newRows[0].element]);
    expect(knock().actions()).toEqual([{ id: 'b', label: 'label-b' }]);
    scanner.destroy();
  });

  it('every action can be run using only Space or Enter keydowns', () => {
    const spies = { a: vi.fn(), b: vi.fn(), c: vi.fn(), d: vi.fn() };
    const scanner = mountScanner({
      mode: 'row-column',
      rows: rowsFrom([
        { rowId: 'r1', items: [{ id: 'a', run: spies.a }, { id: 'b', run: spies.b }] },
        { rowId: 'r2', items: [{ id: 'c', run: spies.c }, { id: 'd', run: spies.d }] },
      ]),
    });
    const rowOf: Record<string, string> = { a: 'r1', b: 'r1', c: 'r2', d: 'r2' };
    const keys = [' ', 'Enter'];
    let presses = 0;
    for (const target of ['d', 'a', 'c', 'b']) {
      let done = false;
      for (let guard = 0; guard < 40 && !done; guard++) {
        const active = knock().active as string;
        if (active === rowOf[target] || active === target) {
          const ev = dom.pressKey(keys[presses++ % 2]);
          expect(ev.preventDefaultCalls).toBe(1);
          vi.advanceTimersByTime(300); // clear the refractory window
          done = active === target;
        } else {
          vi.advanceTimersByTime(1000);
        }
      }
      expect(done).toBe(true);
    }
    for (const spy of Object.values(spies)) expect(spy).toHaveBeenCalledTimes(1);
    // Only keydown was ever registered (the fake DOM throws on anything else).
    expect(dom.windowListenerCount()).toBe(1);
    expect(dom.windowListenerCount('click')).toBe(0);
    scanner.destroy();
  });
});
