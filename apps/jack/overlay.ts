export type Rect = { left: number; top: number; width: number; height: number };

/** Rect of cell (r, c) within `canvasRect`, for a gridSize x gridSize grid. At least 1 px wide and tall. */
export function cellRect(canvasRect: Rect, gridSize: number, r: number, c: number): Rect {
  const cellW = canvasRect.width / gridSize;
  const cellH = canvasRect.height / gridSize;
  return {
    left: canvasRect.left + c * cellW,
    top: canvasRect.top + r * cellH,
    width: Math.max(1, cellW),
    height: Math.max(1, cellH),
  };
}

/** Bounding rect of row r, spanning the first cell to the last cell of that row. */
export function rowRect(canvasRect: Rect, gridSize: number, r: number): Rect {
  const first = cellRect(canvasRect, gridSize, r, 0);
  const last = cellRect(canvasRect, gridSize, r, gridSize - 1);
  return {
    left: first.left,
    top: first.top,
    width: last.left + last.width - first.left,
    height: first.height,
  };
}
