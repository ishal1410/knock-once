import { GRID_SIZE, parseCellKey } from './grid.ts';
import type { CarveState } from './carve.ts';
import { pumpkinBody } from './overlay.ts';

/** Write-only drawing surface; nothing is ever read back from it except canvas size. */
export type DrawTarget = Pick<CanvasRenderingContext2D, 'fillRect' | 'clearRect' | 'save' | 'restore'> & {
  canvas: { width: number; height: number };
  fillStyle: string;
};

const BACKGROUND = 'hsl(260, 30%, 4%)';
const PUMPKIN_BODY = 'hsl(28, 90%, 50%)';
const PUMPKIN_STEM = 'hsl(100, 45%, 25%)';
const CELL_DARK = 'hsl(20, 40%, 6%)';
const CELL_BRIGHT = 'hsl(48, 100%, 70%)';
const CELL_CORE = 'hsl(52, 100%, 85%)';
// Halo layers from outermost to innermost, as fractions of the body size beyond the outline.
const HALO_LAYERS: readonly { grow: number; color: string }[] = [
  { grow: 0.2, color: 'hsla(40, 100%, 55%, 0.08)' },
  { grow: 0.14, color: 'hsla(40, 100%, 55%, 0.12)' },
  { grow: 0.08, color: 'hsla(40, 100%, 55%, 0.18)' },
  { grow: 0.03, color: 'hsla(40, 100%, 60%, 0.26)' },
];

/** Draws background, pumpkin body, and carved/lit cells for `state` onto `ctx`. Reads nothing from `ctx`. */
export function drawPumpkin(ctx: DrawTarget, state: Pick<CarveState, 'carved' | 'lit'>): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  // Square pumpkin body centred on the canvas, leaving room for the halo.
  const body = pumpkinBody(w, h);
  const size = body.width;
  const left = body.left;
  const top = body.top;
  const cell = size / GRID_SIZE;

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, w, h);

  if (state.lit) {
    for (const layer of HALO_LAYERS) {
      const g = size * layer.grow;
      ctx.fillStyle = layer.color;
      ctx.fillRect(left - g, top - g, size + 2 * g, size + 2 * g);
    }
  }

  // Stem, then body.
  ctx.fillStyle = PUMPKIN_STEM;
  ctx.fillRect(left + size * 0.45, top - size * 0.08, size * 0.1, size * 0.1);
  ctx.fillStyle = PUMPKIN_BODY;
  ctx.fillRect(left, top, size, size);

  for (const key of state.carved) {
    const rc = parseCellKey(key);
    if (!rc) continue;
    const x = left + rc.c * cell;
    const y = top + rc.r * cell;
    if (state.lit) {
      ctx.fillStyle = CELL_BRIGHT;
      ctx.fillRect(x, y, cell, cell);
      ctx.fillStyle = CELL_CORE;
      ctx.fillRect(x + cell * 0.25, y + cell * 0.25, cell * 0.5, cell * 0.5);
    } else {
      ctx.fillStyle = CELL_DARK;
      ctx.fillRect(x, y, cell, cell);
    }
  }

  ctx.restore();
}
