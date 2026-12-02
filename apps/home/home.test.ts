import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { doorHref, mountHome, nextDwell } from './home.ts';
import type { Home } from './home.ts';
import { installFakeDom } from '../../kit/test/fake-dom.ts';
import type { FakeDom } from '../../kit/test/fake-dom.ts';

describe('nextDwell', () => {
  it('cycles 1000 -> 1500 -> 2000 -> 1000', () => {
    expect(nextDwell(1000)).toBe(1500);
    expect(nextDwell(1500)).toBe(2000);
    expect(nextDwell(2000)).toBe(1000);
  });

  it('never returns less than 1000, whatever it is given', () => {
    for (const bad of [0, 1, 300, 999, -5, Number.NaN, 12345]) {
      expect(nextDwell(bad)).toBeGreaterThanOrEqual(1000);
    }
    let ms = 1000;
    for (let i = 0; i < 10; i++) {
      ms = nextDwell(ms);
      expect(ms).toBeGreaterThanOrEqual(1000);
    }
  });
});

describe('doorHref', () => {
  it('appends ?dwell=<ms>', () => {
    expect(doorHref('./apps/jack/', 1500)).toBe('./apps/jack/?dwell=1500');
  });
});

let dom: FakeDom;
let home: Home | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  dom = installFakeDom();
});

afterEach(() => {
  home?.scanner.destroy();
  home = undefined;
  dom.uninstall();
  vi.useRealTimers();
});

function makeStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
  };
}

function setup(storage: ReturnType<typeof makeStorage> | undefined = makeStorage()) {
  const main = dom.document.createElement('main');
  main.setAttribute('id', 'home');
  const els: Record<string, any> = {};
  for (const id of ['door-rt', 'door-jack', 'speed']) {
    const el = dom.document.createElement(id === 'speed' ? 'button' : 'a');
    el.setAttribute('id', id);
    main.appendChild(el);
    els[id] = el;
  }
  dom.body.appendChild(main);
  const navigate = vi.fn();
  home = mountHome({ document: dom.document, navigate, storage });
  const knock = (): any => (dom.window as any).__knock;
  return { navigate, knock, els, storage };
}

describe('mountHome', () => {
  it('registers three linear items in order: rt, jack, speed', () => {
    const { knock } = setup();
    expect(knock().screen).toBe('home');
    expect(knock().actions().map((a: any) => a.id)).toEqual(['rt', 'jack', 'speed']);
  });

  it('starts scanning at once, with the first door active', () => {
    const { knock, els } = setup();
    expect(knock().active).toBe('rt');
    expect(els['door-rt'].getAttribute('data-scan-active')).toBe('true');
    expect(dom.queryAll('[data-scan-active]')).toHaveLength(1);
  });

  it('a knock on a door calls the injected navigate with the dwell link', () => {
    const { knock, navigate } = setup();
    knock().run('rt');
    expect(navigate).toHaveBeenLastCalledWith('./apps/rapping-table/?dwell=1000');
    knock().run('jack');
    expect(navigate).toHaveBeenLastCalledWith('./apps/jack/?dwell=1000');
  });

  it('a switch press on the active door navigates', () => {
    const { navigate } = setup();
    vi.advanceTimersByTime(400);
    dom.pressKey(' ');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0][0]).toBe('./apps/rapping-table/?dwell=1000');
  });

  it('the speed item cycles the label and dwell, stores it and updates the door links', () => {
    const { knock, navigate, els, storage } = setup();
    expect(els['speed'].textContent).toBe('Scan speed: Normal');
    knock().run('speed');
    expect(els['speed'].textContent).toBe('Scan speed: Slow');
    expect(storage!.data.get('knock.dwell')).toBe('1500');
    expect(els['door-jack'].getAttribute('href')).toBe('./apps/jack/?dwell=1500');
    knock().run('speed');
    expect(els['speed'].textContent).toBe('Scan speed: Slower');
    knock().run('speed');
    expect(els['speed'].textContent).toBe('Scan speed: Normal');
    expect(storage!.data.get('knock.dwell')).toBe('1000');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('restores a stored dwell and ignores an invalid one', () => {
    const a = setup(makeStorage({ 'knock.dwell': '2000' }));
    expect(a.els['speed'].textContent).toBe('Scan speed: Slower');
    expect(a.els['door-rt'].getAttribute('href')).toBe('./apps/rapping-table/?dwell=2000');
    home!.scanner.destroy();
    dom.uninstall();
    dom = installFakeDom();
    const b = setup(makeStorage({ 'knock.dwell': '100' }));
    expect(b.els['speed'].textContent).toBe('Scan speed: Normal');
  });

  it('works without storage', () => {
    const { knock, els } = setup(undefined as any);
    knock().run('speed');
    expect(els['speed'].textContent).toBe('Scan speed: Slow');
  });

  it('snapshot reports the dwell', () => {
    const { knock } = setup();
    expect(knock().snapshot()).toEqual({ dwell: 1000 });
  });
});
