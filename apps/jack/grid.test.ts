import { describe, it, expect } from 'vitest';
import {
  GRID_SIZE,
  cellKey,
  parseCellKey,
  cellLabel,
  EYES_STENCIL,
  MOUTH_STENCIL,
} from './grid.ts';

describe('grid', () => {
  it('GRID_SIZE is 10', () => {
    expect(GRID_SIZE).toBe(10);
  });

  it('cellKey and parseCellKey are inverses for every in-range cell', () => {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        expect(parseCellKey(cellKey(r, c))).toEqual({ r, c });
      }
    }
  });

  it('parseCellKey rejects out-of-range keys', () => {
    for (const k of ['10-0', '0-10', '-1-0', '0--1', '99-99', '10-10']) {
      expect(parseCellKey(k)).toBeNull();
    }
  });

  it('parseCellKey rejects non-integer keys', () => {
    for (const k of ['1.5-2', '2-1.5', 'a-b', '1e1-0', 'NaN-0', 'Infinity-0']) {
      expect(parseCellKey(k)).toBeNull();
    }
  });

  it('parseCellKey rejects malformed keys', () => {
    for (const k of ['', '-', '1', '1-', '-1', '1-2-3', ' 1-2', '1-2 ', '1,2', 'cell-1-2', '03-4']) {
      expect(parseCellKey(k)).toBeNull();
    }
  });

  it('cellLabel gives the corner labels', () => {
    expect(cellLabel(0, 0)).toBe('Row 1 column 1');
    expect(cellLabel(9, 9)).toBe('Row 10 column 10');
  });

  it('cellLabel is 1 to 40 characters for every cell', () => {
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const len = cellLabel(r, c).length;
        expect(len).toBeGreaterThanOrEqual(1);
        expect(len).toBeLessThanOrEqual(40);
      }
    }
  });

  it('eyes stencil has the 8 cells from the requirements', () => {
    const expected = [
      [2, 2], [3, 1], [3, 2], [3, 3], [2, 7], [3, 6], [3, 7], [3, 8],
    ].map(([r, c]) => cellKey(r, c));
    expect(EYES_STENCIL).toHaveLength(8);
    expect(new Set(EYES_STENCIL)).toEqual(new Set(expected));
  });

  it('eyes stencil is two separate eyes with at least a 2-column gap', () => {
    const cols = EYES_STENCIL.map((k) => parseCellKey(k)!.c).sort((a, b) => a - b);
    const left = cols.filter((c) => c < GRID_SIZE / 2);
    const right = cols.filter((c) => c >= GRID_SIZE / 2);
    expect(left).toHaveLength(4);
    expect(right).toHaveLength(4);
    // Columns strictly between the eyes that hold no eye cell.
    expect(Math.min(...right) - Math.max(...left) - 1).toBeGreaterThanOrEqual(2);
    // Mirror images of each other across the grid centre.
    const mirrored = new Set(EYES_STENCIL.map((k) => {
      const { r, c } = parseCellKey(k)!;
      return cellKey(r, GRID_SIZE - 1 - c);
    }));
    expect(mirrored).toEqual(new Set(EYES_STENCIL));
  });

  it('mouth stencil has the 12 cells from the requirements', () => {
    const expected = [
      [5, 2], [5, 7], [6, 2], [6, 3], [6, 4], [6, 5], [6, 6], [6, 7],
      [7, 3], [7, 4], [7, 5], [7, 6],
    ].map(([r, c]) => cellKey(r, c));
    expect(MOUTH_STENCIL).toHaveLength(12);
    expect(new Set(MOUTH_STENCIL)).toEqual(new Set(expected));
  });

  it('every stencil key parses and has no duplicates', () => {
    for (const stencil of [EYES_STENCIL, MOUTH_STENCIL]) {
      expect(new Set(stencil).size).toBe(stencil.length);
      for (const k of stencil) expect(parseCellKey(k)).not.toBeNull();
    }
  });
});
