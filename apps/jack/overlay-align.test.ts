// Requirement 3.1, 3.2: overlays sit within 1 CSS px of the cells drawn on the canvas.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountJack } from './app.ts';
import type { Jack } from './app.ts';
import { installFakeDom } from '../../kit/test/fake-dom.ts';
import type { FakeDom } from '../../kit/test/fake-dom.ts';

type Rect = { left: number; top: number; width: number; height: number };
const CELL_DARK = 'hsl(20, 40%, 6%)';
const CANVAS_PX = 800;

let dom: FakeDom;
let mounted: Jack | undefined;
beforeEach(() => {
  dom = installFakeDom();
});
afterEach(() => {
  mounted?.scanner.destroy();
  mounted = undefined;
  dom.uninstall();
});

function setup(display: number) {
  const calls: { style: string; rect: Rect }[] = [];
  const ctx = {
    canvas: { width: CANVAS_PX, height: CANVAS_PX },
    fillStyle: '',
    fillRect(x: number, y: number, w: number, h: number) {
      calls.push({ style: ctx.fillStyle, rect: { left: x, top: y, width: w, height: h } });
    },
    strokeStyle: '',
    lineWidth: 1,
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    ellipse() {},
    fill() {},
    stroke() {},
    moveTo() {},
    quadraticCurveTo() {},
    closePath() {},
  };
  const canvas = {
    width: CANVAS_PX,
    height: CANVAS_PX,
    getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: display, height: display }),
  };
  const tools = dom.document.createElement('div');
  const overlay = dom.document.createElement('div');
  const status = dom.document.createElement('div');
  for (const el of [tools, overlay, status]) dom.body.appendChild(el);
  mounted = mountJack({
    document: dom.document,
    url: { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} },
    canvas,
    tools,
    overlay,
    status,
  });
  const knock = (dom.window as any).__knock;
  return { calls, knock, app: mounted };
}

function styleRect(el: { getAttribute(n: string): string | null }): Rect {
  const style = el.getAttribute('style') ?? '';
  const get = (k: string): number => Number(new RegExp(`(?:^|;)${k}:([-\\d.]+)px`).exec(style)?.[1]);
  return { left: get('left'), top: get('top'), width: get('width'), height: get('height') };
}

function expectClose(actual: Rect, expected: Rect): void {
  for (const k of ['left', 'top', 'width', 'height'] as const) {
    expect(Math.abs(actual[k] - expected[k]), `${k}: ${actual[k]} vs ${expected[k]}`).toBeLessThanOrEqual(1);
  }
}

/** Drawn rect of cell (r, c) in CSS px, read from the recorded fillRect calls. */
function drawnCell(display: number, r: number, c: number): Rect {
  const { calls, knock } = setup(display);
  calls.length = 0;
  knock.run(`cell-${r}-${c}`);
  const dark = calls.filter((x) => x.style === CELL_DARK);
  expect(dark).toHaveLength(1);
  mounted!.scanner.destroy();
  mounted = undefined;
  const s = display / CANVAS_PX;
  const d = dark[0].rect;
  return { left: d.left * s, top: d.top * s, width: d.width * s, height: d.height * s };
}

describe('JACK overlays match the drawn grid (Requirement 3.1, 3.2)', () => {
  for (const display of [600, 1000]) {
    it(`corner cells and their rows at ${display}x${display} CSS px`, () => {
      const drawn = new Map<string, Rect>();
      for (const [r, c] of [[0, 0], [0, 9], [9, 0], [9, 9]]) drawn.set(`${r}-${c}`, drawnCell(display, r, c));

      const { app } = setup(display);
      for (const [r, c] of [[0, 0], [0, 9], [9, 0], [9, 9]]) {
        const row = app.rows[r + 1];
        const rowBox = styleRect(row.element as any);
        const cellBox = styleRect(row.items[c].element as any);
        // Cell overlays are positioned inside their row element.
        expectClose(
          { left: rowBox.left + cellBox.left, top: rowBox.top + cellBox.top, width: cellBox.width, height: cellBox.height },
          drawn.get(`${r}-${c}`)!,
        );
      }
      for (const r of [0, 9]) {
        const first = drawn.get(`${r}-0`)!;
        const last = drawn.get(`${r}-9`)!;
        expectClose(styleRect(app.rows[r + 1].element as any), {
          left: first.left,
          top: first.top,
          width: last.left + last.width - first.left,
          height: first.height,
        });
      }
    });
  }
});
