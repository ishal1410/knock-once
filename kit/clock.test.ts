// The default clock must be monotonic: setting the system clock back must not
// freeze the highlight or presses.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindSwitch } from './switch.ts';
import { mountScanner } from './registry.ts';
import type { Scanner } from './registry.ts';
import { installFakeDom } from './test/fake-dom.ts';
import type { FakeDom } from './test/fake-dom.ts';

const HOUR = 3_600_000;

let dom: FakeDom;
let scanner: Scanner | undefined;
let wall = 10 * HOUR;
let mono = 1000;

beforeEach(() => {
  dom = installFakeDom();
  wall = 10 * HOUR;
  mono = 1000;
  vi.spyOn(Date, 'now').mockImplementation(() => wall);
  vi.spyOn(performance, 'now').mockImplementation(() => mono);
});
afterEach(() => {
  scanner?.destroy();
  scanner = undefined;
  vi.restoreAllMocks();
  dom.uninstall();
});

describe('default clock is monotonic', () => {
  it('bindSwitch stamps presses with performance.now()', () => {
    const presses: number[] = [];
    const stop = bindSwitch(dom.window, (p) => presses.push(p.now));
    mono = 4321;
    dom.pressKey(' ');
    stop();
    expect(presses).toEqual([4321]);
  });

  it('mountScanner keeps scanning and accepting presses after the wall clock is set back', () => {
    let tick: () => void = () => {};
    const items = ['a', 'b', 'c'].map((id) => {
      const element = dom.document.createElement('div');
      return { id, label: id, element, run: vi.fn() };
    });
    const row = dom.document.createElement('div');
    for (const i of items) row.appendChild(i.element);
    dom.body.appendChild(row);
    scanner = mountScanner({
      mode: 'linear',
      rows: [{ id: 'r', element: row, items }],
      setIntervalFn: (h) => {
        tick = h;
        return 1;
      },
      clearIntervalFn: () => {},
    });
    const knock = (dom.window as any).__knock;
    expect(knock.active).toBe('a');

    wall -= HOUR; // system clock set back one hour
    mono += 1000;
    tick();
    expect(knock.active).toBe('b');

    wall -= HOUR;
    mono += 400;
    dom.pressKey('Enter');
    expect(items[1].run).toHaveBeenCalledTimes(1);
  });
});
