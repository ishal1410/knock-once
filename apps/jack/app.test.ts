import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { mountScanner } from '../../kit/registry.ts';
import { mountJack } from './app.ts';
import type { Jack } from './app.ts';
import { installFakeDom } from '../../kit/test/fake-dom.ts';
import type { FakeDom } from '../../kit/test/fake-dom.ts';

// Wrap the real mountScanner so tests can read the options JACK passes to it.
vi.mock('../../kit/registry.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kit/registry.ts')>();
  return { ...actual, mountScanner: vi.fn(actual.mountScanner) };
});

let dom: FakeDom;
let mounted: Jack | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  dom = installFakeDom();
});

afterEach(() => {
  mounted?.scanner.destroy();
  mounted = undefined;
  dom.uninstall();
  vi.useRealTimers();
});

/** A canvas stand-in with a recording 2d context, a fixed size and a fixed bounding rect. */
export function makeFakeCanvas() {
  const ctx = {
    canvas: { width: 400, height: 400 },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
  };
  const canvas = {
    getContext: vi.fn((_kind: '2d') => ctx),
    toBlob: vi.fn((cb: (blob: Blob | null) => void, _type?: string) => cb(null)),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
  };
  return { canvas, ctx };
}

export type SetupOverrides = {
  canvas?: any;
  url?: any;
  createAnchor?: () => any;
  navigate?: (href: string) => void;
};

/** Create the page elements in the fake DOM and mount JACK. Reusable by later tests. */
export function setup(overrides: SetupOverrides = {}) {
  const fake = makeFakeCanvas();
  const tools = dom.document.createElement('div');
  const overlay = dom.document.createElement('div');
  const status = dom.document.createElement('div');
  dom.body.appendChild(tools);
  dom.body.appendChild(overlay);
  dom.body.appendChild(status);
  status.textContent = '';
  const url = overrides.url ?? {
    createObjectURL: vi.fn(() => 'blob:fake'),
    revokeObjectURL: vi.fn(),
  };
  mounted = mountJack({
    document: dom.document,
    url,
    canvas: overrides.canvas ?? fake.canvas,
    tools,
    overlay,
    status,
    createAnchor: overrides.createAnchor,
    navigate: overrides.navigate,
  });
  const knock = (): any => (dom.window as any).__knock;
  return { app: mounted, knock, fake, tools, overlay, status, url };
}

const TOOL_IDS = ['stencil-eyes', 'stencil-mouth', 'mode-toggle', 'undo', 'light', 'save', 'go-home'];

describe('jack structure and API', () => {
  it('registers the tools row then grid-0..grid-9 in order', () => {
    const { app } = setup();
    expect(app.rows.map((r) => r.id)).toEqual([
      'tools',
      ...Array.from({ length: 10 }, (_, r) => `grid-${r}`),
    ]);
  });

  it('registers the 7 tool ids in order', () => {
    const { app } = setup();
    expect(app.rows[0].items.map((i) => i.id)).toEqual(TOOL_IDS);
  });

  it('registers 10 cells per grid row in column order', () => {
    const { app } = setup();
    for (let r = 0; r < 10; r++) {
      const row = app.rows[r + 1];
      expect(row.items.map((i) => i.id)).toEqual(
        Array.from({ length: 10 }, (_, c) => `cell-${r}-${c}`),
      );
    }
  });

  it('exposes 107 unique action ids', () => {
    const { knock } = setup();
    const actions: { id: string; label: string }[] = knock().actions();
    expect(actions).toHaveLength(107);
    expect(new Set(actions.map((a) => a.id)).size).toBe(107);
  });

  it('go-home is labelled Home and calls the injected navigate with ../../ plus the search', () => {
    dom.setSearch('?dwell=2000');
    const navigate = vi.fn();
    const { app, knock } = setup({ navigate });
    const home = app.rows[0].items.at(-1)!;
    expect(home.id).toBe('go-home');
    expect(home.element.textContent).toBe('Home');
    knock().run('cell-0-0');
    const before = JSON.stringify(knock().snapshot());
    knock().run('go-home');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('../../?dwell=2000');
    expect(JSON.stringify(knock().snapshot())).toBe(before);
  });

  it('gives every action a 1-40 character label equal to its visible text', () => {
    const { app, knock } = setup();
    const byId = new Map<string, { id: string; label: string }>(
      knock().actions().map((a: { id: string; label: string }) => [a.id, a]),
    );
    for (const row of app.rows) {
      for (const item of row.items) {
        const label = byId.get(item.id)!.label;
        expect(label.length).toBeGreaterThanOrEqual(1);
        expect(label.length).toBeLessThanOrEqual(40);
        expect(label).toBe(item.element.textContent);
      }
    }
  });

  it('reports screen "jack" and mode "row-column"', () => {
    const { knock } = setup();
    expect(knock().screen).toBe('jack');
    const opts = vi.mocked(mountScanner).mock.calls.at(-1)![0];
    expect(opts.mode).toBe('row-column');
    expect(opts.screen).toBe('jack');
  });

  it('run("nope") throws and leaves the snapshot unchanged', () => {
    const { knock } = setup();
    knock().run('cell-0-0');
    const before = JSON.stringify(knock().snapshot());
    expect(() => knock().run('nope')).toThrow('unknown action id: nope');
    expect(JSON.stringify(knock().snapshot())).toBe(before);
  });

  it('shows "Mode: Carve" at start and updates text and label on toggle', () => {
    const { app, knock } = setup();
    const toggle = app.rows[0].items.find((i) => i.id === 'mode-toggle')!;
    const labelOf = (): string =>
      knock().actions().find((a: { id: string }) => a.id === 'mode-toggle').label;
    expect(toggle.element.textContent).toBe('Mode: Carve');
    expect(labelOf()).toBe('Mode: Carve');
    knock().run('mode-toggle');
    expect(toggle.element.textContent).not.toBe('Mode: Carve');
    expect(toggle.element.textContent).toBe('Mode: Uncarve');
    expect(labelOf()).toBe('Mode: Uncarve');
    knock().run('mode-toggle');
    expect(toggle.element.textContent).toBe('Mode: Carve');
    expect(labelOf()).toBe('Mode: Carve');
  });
});

describe('jack run/press equivalence', () => {
  // Feature: jack, Property 13
  it('run(id) and the item\'s own run() produce the same snapshot', () => {
    // Validates: Requirements 10.7
    const ids = [
      ...TOOL_IDS,
      ...Array.from({ length: 100 }, (_, i) => `cell-${Math.floor(i / 10)}-${i % 10}`),
    ];
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...ids), { maxLength: 30 }), (seq) => {
        const viaRun = setup();
        const runSnaps: string[] = [];
        for (const id of seq) {
          viaRun.knock().run(id);
          runSnaps.push(JSON.stringify(viaRun.knock().snapshot()));
        }
        mounted?.scanner.destroy();
        mounted = undefined;

        const viaItem = setup();
        const items = new Map(viaItem.app.rows.flatMap((r) => r.items).map((i) => [i.id, i]));
        const itemSnaps: string[] = [];
        for (const id of seq) {
          items.get(id)!.run();
          itemSnaps.push(JSON.stringify(viaItem.knock().snapshot()));
        }
        expect(itemSnaps).toEqual(runSnaps);
        viaItem.app.scanner.destroy();
        mounted = undefined;
      }),
      { numRuns: 100 },
    );
  });
});

describe('jack save flow', () => {
  // Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7
  const FAIL_TEXT = 'Could not save the pumpkin';

  function makeAnchor() {
    const anchor = { href: '', download: '', click: vi.fn() };
    return { anchor, createAnchor: vi.fn(() => anchor) };
  }

  function makeCanvas(toBlob?: (cb: (blob: Blob | null) => void, type?: string) => void) {
    const { canvas } = makeFakeCanvas();
    if (toBlob === undefined) delete (canvas as any).toBlob;
    else canvas.toBlob = vi.fn(toBlob);
    return canvas;
  }

  it('success: one toBlob, one URL, one click as jack.png, one revoke, message cleared', () => {
    const blob = { size: 1 } as unknown as Blob;
    const canvas = makeCanvas((cb) => cb(blob));
    const { anchor, createAnchor } = makeAnchor();
    const { knock, status, url } = setup({ canvas, createAnchor });
    status.textContent = FAIL_TEXT;
    knock().run('cell-1-1');
    const before = JSON.stringify(knock().snapshot());

    knock().run('save');

    expect(canvas.toBlob).toHaveBeenCalledTimes(1);
    expect(vi.mocked(canvas.toBlob).mock.calls[0][1]).toBe('image/png');
    expect(url.createObjectURL).toHaveBeenCalledTimes(1);
    expect(url.createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchor.download).toBe('jack.png');
    expect(anchor.href).toBe('blob:fake');
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(url.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(url.revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    expect(status.textContent).toBe('');
    expect(JSON.stringify(knock().snapshot())).toBe(before);
  });

  const failures: [string, () => any][] = [
    ['null blob', () => makeCanvas((cb) => cb(null))],
    [
      'throwing toBlob',
      () =>
        makeCanvas(() => {
          throw new Error('boom');
        }),
    ],
    ['missing toBlob', () => makeCanvas(undefined)],
  ];

  for (const [name, build] of failures) {
    it(`failure (${name}): shows message, no URL, no download, state unchanged`, () => {
      const canvas = build();
      const { anchor, createAnchor } = makeAnchor();
      const { knock, status, url } = setup({ canvas, createAnchor });
      knock().run('cell-2-3');
      const before = JSON.stringify(knock().snapshot());

      knock().run('save');

      expect(status.textContent).toBe(FAIL_TEXT);
      expect(url.createObjectURL).not.toHaveBeenCalled();
      expect(url.revokeObjectURL).not.toHaveBeenCalled();
      expect(anchor.click).not.toHaveBeenCalled();
      expect(JSON.stringify(knock().snapshot())).toBe(before);
    });
  }

  it('a later successful save clears an earlier failure message', () => {
    let blob: Blob | null = null;
    const canvas = makeCanvas((cb) => cb(blob));
    const { createAnchor } = makeAnchor();
    const { knock, status } = setup({ canvas, createAnchor });
    knock().run('save');
    expect(status.textContent).toBe(FAIL_TEXT);
    blob = { size: 1 } as unknown as Blob;
    knock().run('save');
    expect(status.textContent).toBe('');
  });
});

describe('jack overlay and light wiring', () => {
  // Validates: Requirements 3.5, 3.7, 8.1, 8.5, 11.2
  function sizedCanvas() {
    const fake = makeFakeCanvas();
    const size = { width: 400, height: 400 };
    (fake.canvas as any).getBoundingClientRect = () => ({ left: 0, top: 0, ...size });
    return { ...fake, size };
  }

  function overlayElements(app: Jack) {
    return app.rows.slice(1).flatMap((row) => [row.element, ...row.items.map((i) => i.element)]);
  }

  const drawCalls = (ctx: ReturnType<typeof makeFakeCanvas>['ctx']): number =>
    ctx.fillRect.mock.calls.length + ctx.clearRect.mock.calls.length;

  it('zero-size canvas hides all overlays and rows without changing the active element; non-zero size realigns', () => {
    const { canvas, size } = sizedCanvas();
    const { app, knock } = setup({ canvas });
    const els = overlayElements(app);
    expect(els).toHaveLength(110);
    for (const el of els) expect(el.hasAttribute('hidden')).toBe(false);

    const activeBefore = knock().active;

    size.width = 0;
    size.height = 0;
    knock().run('light');
    for (const el of els) expect(el.hasAttribute('hidden')).toBe(true);
    expect(knock().active).toEqual(activeBefore);

    size.width = 800;
    size.height = 600;
    knock().run('light');
    for (const el of els) expect(el.hasAttribute('hidden')).toBe(false);
    expect(knock().active).toEqual(activeBefore);
    // Row 0 spans the drawn pumpkin body: 0.72 of the 400 px bitmap, scaled 2x
    // horizontally to the 800 px display, centred (Requirement 3.2).
    expect(app.rows[1].element.getAttribute('style')).toContain('left:112px');
    expect(app.rows[1].element.getAttribute('style')).toContain('width:576px');
    expect(app.rows[10].items[9].element.hasAttribute('hidden')).toBe(false);
  });

  it('the resize observer watches the canvas and the overlay, and realigns on a callback', () => {
    const g = globalThis as any;
    const saved = g.ResizeObserver;
    const observed: unknown[] = [];
    let callback: (() => void) | null = null;
    g.ResizeObserver = class {
      constructor(cb: () => void) {
        callback = cb;
      }
      observe(el: unknown) {
        observed.push(el);
      }
    };
    try {
      const { canvas, size } = sizedCanvas();
      (canvas as any).nodeType = 1;
      const { app, overlay } = setup({ canvas });
      expect(observed.includes(canvas), 'observes the canvas').toBe(true);
      expect(observed.includes(overlay), 'observes the overlay').toBe(true);
      size.width = 0;
      callback!();
      for (const el of overlayElements(app)) expect(el.hasAttribute('hidden')).toBe(true);
    } finally {
      if (saved === undefined) delete g.ResizeObserver;
      else g.ResizeObserver = saved;
    }
  });

  it('a zero width alone, or a zero height alone, hides the overlays', () => {
    for (const dim of ['width', 'height'] as const) {
      const { canvas, size } = sizedCanvas();
      const { app, knock } = setup({ canvas });
      size[dim] = 0;
      knock().run('light');
      for (const el of overlayElements(app)) expect(el.hasAttribute('hidden')).toBe(true);
      mounted?.scanner.destroy();
      mounted = undefined;
    }
  });

  it('light sets body data-lit so the page background switches with the canvas', () => {
    const { knock } = setup();
    expect(dom.body.getAttribute('data-lit')).toBe('false');
    knock().run('light');
    expect(dom.body.getAttribute('data-lit')).toBe('true');
    knock().run('light');
    expect(dom.body.getAttribute('data-lit')).toBe('false');
  });

  it('light toggles snapshot().lit and redraws the canvas each time', () => {
    const { knock, fake } = setup();
    expect(knock().snapshot().lit).toBe(false);

    let calls = drawCalls(fake.ctx);
    knock().run('light');
    expect(knock().snapshot().lit).toBe(true);
    expect(drawCalls(fake.ctx)).toBeGreaterThan(calls);

    calls = drawCalls(fake.ctx);
    knock().run('light');
    expect(knock().snapshot().lit).toBe(false);
    expect(drawCalls(fake.ctx)).toBeGreaterThan(calls);
  });

  it('the app schedules no setTimeout or requestAnimationFrame, and no timer beyond the kit scanner', () => {
    const g = globalThis as any;
    const hadRaf = 'requestAnimationFrame' in g;
    const savedRaf = g.requestAnimationFrame;
    g.requestAnimationFrame = () => 0;
    const timeout = vi.spyOn(g, 'setTimeout');
    const interval = vi.spyOn(g, 'setInterval');
    const raf = vi.spyOn(g, 'requestAnimationFrame');
    try {
      const { knock } = setup();
      const intervalsAfterMount = interval.mock.calls.length;
      expect(intervalsAfterMount).toBeLessThanOrEqual(1);

      knock().run('light');
      knock().run('cell-0-0');
      knock().run('stencil-eyes');
      knock().run('mode-toggle');
      knock().run('undo');
      knock().run('save');
      vi.advanceTimersByTime(5000);

      expect(timeout).not.toHaveBeenCalled();
      expect(raf).not.toHaveBeenCalled();
      expect(interval.mock.calls.length).toBe(intervalsAfterMount);
    } finally {
      timeout.mockRestore();
      interval.mockRestore();
      raf.mockRestore();
      if (hadRaf) g.requestAnimationFrame = savedRaf;
      else delete g.requestAnimationFrame;
    }
  });
});
