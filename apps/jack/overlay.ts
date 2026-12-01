export type Rect = { left: number; top: number; width: number; height: number };

/** Fraction of the shorter canvas side taken by the square pumpkin body (room for the halo). */
export const BODY_FRACTION = 0.72;

/**
 * The square pumpkin body (the cell grid) centred in a `width` x `height` area.
 * The one geometry source for both drawing (canvas px) and overlays (CSS px).
 */
export function pumpkinBody(width: number, height: number): Rect {
  const size = Math.min(width, height) * BODY_FRACTION;
  return { left: (width - size) / 2, top: (height - size) / 2, width: size, height: size };
}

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
