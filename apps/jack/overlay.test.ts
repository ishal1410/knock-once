import { describe, expect, it } from 'vitest';
import { cellRect, rowRect } from './overlay.ts';
import type { Rect } from './overlay.ts';

const N = 10;

function close(actual: Rect, expected: Rect): void {
  expect(Math.abs(actual.left - expected.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.top - expected.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.width - expected.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(actual.height - expected.height)).toBeLessThanOrEqual(1);
}

const canvases: Rect[] = [
  { left: 10, top: 20, width: 320, height: 320 },
  { left: 100, top: 50, width: 1280, height: 640 },
  { left: 0, top: 0, width: 3840, height: 2160 },
];

describe('overlay geometry', () => {
  for (const cv of canvases) {
    describe(`canvas width ${cv.width}`, () => {
      const cw = cv.width / N;
      const ch = cv.height / N;

      it('corner cells', () => {
        close(cellRect(cv, N, 0, 0), { left: cv.left, top: cv.top, width: cw, height: ch });
        close(cellRect(cv, N, 0, N - 1), { left: cv.left + cv.width - cw, top: cv.top, width: cw, height: ch });
        close(cellRect(cv, N, N - 1, 0), { left: cv.left, top: cv.top + cv.height - ch, width: cw, height: ch });
        close(cellRect(cv, N, N - 1, N - 1), {
          left: cv.left + cv.width - cw,
          top: cv.top + cv.height - ch,
          width: cw,
          height: ch,
        });
      });

      it('edge cells', () => {
        close(cellRect(cv, N, 0, 4), { left: cv.left + 4 * cw, top: cv.top, width: cw, height: ch });
        close(cellRect(cv, N, 7, 0), { left: cv.left, top: cv.top + 7 * ch, width: cw, height: ch });
        close(cellRect(cv, N, 5, N - 1), {
          left: cv.left + cv.width - cw,
          top: cv.top + 5 * ch,
          width: cw,
          height: ch,
        });
      });

      it('middle cell', () => {
        close(cellRect(cv, N, 5, 5), { left: cv.left + 5 * cw, top: cv.top + 5 * ch, width: cw, height: ch });
      });

      it('full-row boxes span the canvas width', () => {
        for (const r of [0, 4, N - 1]) {
          close(rowRect(cv, N, r), { left: cv.left, top: cv.top + r * ch, width: cv.width, height: ch });
        }
      });
    });
  }

  it('cells are at least 1 px wide and tall', () => {
    const tiny: Rect = { left: 0, top: 0, width: 5, height: 5 };
    const c = cellRect(tiny, N, 3, 3);
    expect(c.width).toBeGreaterThanOrEqual(1);
    expect(c.height).toBeGreaterThanOrEqual(1);
  });

  it('a grid size of 4 yields 4 rows with 4 cells each that tile the canvas', () => {
    const cv: Rect = { left: 0, top: 0, width: 1280, height: 640 };
    const n = 4;
    const rows = Array.from({ length: n }, (_, r) => rowRect(cv, n, r));
    expect(rows).toHaveLength(4);
    rows.forEach((row, r) => {
      close(row, { left: 0, top: r * 160, width: 1280, height: 160 });
      const cells = Array.from({ length: n }, (_, c) => cellRect(cv, n, r, c));
      expect(cells).toHaveLength(4);
      cells.forEach((cell, c) => close(cell, { left: c * 320, top: r * 160, width: 320, height: 160 }));
    });
  });
});
