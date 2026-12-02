export const GRID_SIZE = 10;

export type CellKey = string; // "<r>-<c>"

export function cellKey(r: number, c: number): CellKey {
  return `${r}-${c}`;
}

/** Returns null for a malformed key or any r/c outside 0..GRID_SIZE-1. */
export function parseCellKey(key: string): { r: number; c: number } | null {
  if (typeof key !== 'string') return null;
  const m = /^(\d+)-(\d+)$/.exec(key);
  if (!m) return null;
  const r = Number(m[1]);
  const c = Number(m[2]);
  if (!Number.isInteger(r) || !Number.isInteger(c)) return null;
  if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return null;
  // Reject non-canonical forms such as "03-4" so cellKey/parseCellKey are exact inverses.
  if (cellKey(r, c) !== key) return null;
  return { r, c };
}

/** "Row <r+1> column <c+1>" */
export function cellLabel(r: number, c: number): string {
  return `Row ${r + 1} column ${c + 1}`;
}

// Two triangle eyes with a 2-column gap (columns 4 and 5), mirrored across the grid centre.
export const EYES_STENCIL: readonly CellKey[] = [
  cellKey(2, 2),
  cellKey(3, 1),
  cellKey(3, 2),
  cellKey(3, 3),
  cellKey(2, 7),
  cellKey(3, 6),
  cellKey(3, 7),
  cellKey(3, 8),
];

export const MOUTH_STENCIL: readonly CellKey[] = [
  cellKey(5, 2),
  cellKey(5, 7),
  cellKey(6, 2),
  cellKey(6, 3),
  cellKey(6, 4),
  cellKey(6, 5),
  cellKey(6, 6),
  cellKey(6, 7),
  cellKey(7, 3),
  cellKey(7, 4),
  cellKey(7, 5),
  cellKey(7, 6),
];
