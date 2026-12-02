import { GRID_SIZE, parseCellKey } from './grid.ts';
import type { CarveState } from './carve.ts';
import { pumpkinBody } from './overlay.ts';

/** Write-only drawing surface; nothing is ever read back from it except canvas size. */
export type DrawTarget = Pick<
  CanvasRenderingContext2D,
  | 'fillRect'
  | 'clearRect'
  | 'save'
  | 'restore'
  | 'beginPath'
  | 'ellipse'
  | 'fill'
  | 'stroke'
  | 'moveTo'
  | 'quadraticCurveTo'
  | 'closePath'
> & {
  canvas: { width: number; height: number };
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
};

// Backgrounds equal the page exactly (velvet #26142B unlit, night #120810 lit), so the canvas edge never shows.
const BACKGROUND = 'hsl(287, 36.5%, 12.35%)';
const BACKGROUND_LIT = 'hsl(312, 38.5%, 5.1%)';
// Ember: Requirement 12.1 flesh; candle #FFE680 against it is 3.28:1 (Requirement 12.4).
const PUMPKIN_BODY = 'hsl(26, 90%, 42%)';
const PUMPKIN_RIB = 'hsl(25, 91%, 34%)';
const PUMPKIN_STEM = 'hsl(88, 44%, 29%)';
const FLOOR_SHADOW = 'hsl(290, 40%, 7%)';
const CELL_DARK = 'hsl(20, 40%, 6%)';
const CELL_BRIGHT = 'hsl(48, 100%, 70%)';
const CELL_CORE = 'hsl(52, 100%, 85%)';
// Halo layers from outermost to innermost. `reach` is the share of the free space between the
// silhouette and the canvas edge that the layer covers, so the outermost layer ends inside the canvas
// and the glow fades to the plain background before the edge.
const HALO_LAYERS: readonly { reach: number; color: string }[] = [
  { reach: 1, color: 'hsla(40, 100%, 55%, 0.08)' },
  { reach: 0.7, color: 'hsla(40, 100%, 55%, 0.12)' },
  { reach: 0.4, color: 'hsla(40, 100%, 55%, 0.18)' },
  { reach: 0.15, color: 'hsla(40, 100%, 60%, 0.26)' },
];
// Canvas px kept clear between the outermost halo and the canvas edge.
const HALO_EDGE_MARGIN = 2;

// Lobes as fractions of the grid size S, centred on the grid centre: [centre x, half-width, half-height].
// Outer lobes first, then inner, then the centre lobe on top.
const LOBES: readonly [number, number, number][] = [
  [-0.417, 0.226, 0.582],
  [0.417, 0.226, 0.582],
  [-0.208, 0.226, 0.582],
  [0.208, 0.226, 0.582],
  [0, 0.234, 0.599],
];
// Outline of the whole silhouette, used for the halo and the floor shadow.
const SILHOUETTE_RX = 0.643;
const SILHOUETTE_RY = 0.599;
// Rib seams where neighbouring lobes meet: [x, outward bulge].
const RIBS: readonly [number, number][] = [
  [-0.312, -0.05],
  [-0.104, -0.03],
  [0.104, 0.03],
  [0.312, 0.05],
];
const RIB_HALF_HEIGHT = 0.5;

function filledEllipse(ctx: DrawTarget, x: number, y: number, rx: number, ry: number): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fill();
}

/** Draws background, halo, shadow, stem, lobes, ribs and carved/lit cells for `state`. Reads nothing from `ctx`. */
export function drawPumpkin(ctx: DrawTarget, state: Pick<CarveState, 'carved' | 'lit'>): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  // The square cell grid, centred on the canvas. The lobes are drawn around it.
  const body = pumpkinBody(w, h);
  const S = body.width;
  const left = body.left;
  const top = body.top;
  const cx = left + S / 2;
  const cy = top + S / 2;
  const cell = S / GRID_SIZE;

  ctx.save();
  ctx.clearRect(0, 0, w, h);
  // 1. Background.
  ctx.fillStyle = state.lit ? BACKGROUND_LIT : BACKGROUND;
  ctx.fillRect(0, 0, w, h);

  // 2. Halo, as concentric ellipses around the silhouette.
  if (state.lit) {
    const rx0 = S * SILHOUETTE_RX;
    const ry0 = S * SILHOUETTE_RY;
    const freeX = Math.max(0, Math.min(cx, w - cx) - HALO_EDGE_MARGIN - rx0);
    const freeY = Math.max(0, Math.min(cy, h - cy) - HALO_EDGE_MARGIN - ry0);
    for (const layer of HALO_LAYERS) {
      ctx.fillStyle = layer.color;
      filledEllipse(ctx, cx, cy, rx0 + freeX * layer.reach, ry0 + freeY * layer.reach);
    }
  }

  // 3. Floor shadow under the pumpkin.
  ctx.fillStyle = FLOOR_SHADOW;
  filledEllipse(ctx, cx, cy + S * 0.585, S * 0.55, S * 0.05);

  // 4. Stem: a short curl; its base is hidden under the centre lobe.
  ctx.strokeStyle = PUMPKIN_STEM;
  ctx.lineWidth = S * 0.045;
  ctx.beginPath();
  ctx.moveTo(cx, cy - S * 0.55);
  ctx.quadraticCurveTo(cx - S * 0.02, cy - S * 0.64, cx + S * 0.07, cy - S * 0.665);
  ctx.stroke();

  // 5. Lobes: outer, inner, centre.
  ctx.fillStyle = PUMPKIN_BODY;
  for (const [x, rx, ry] of LOBES) {
    filledEllipse(ctx, cx + S * x, cy, S * rx, S * ry);
  }

  // 6. Rib seams between the lobes.
  ctx.strokeStyle = PUMPKIN_RIB;
  ctx.lineWidth = 3;
  for (const [x, bulge] of RIBS) {
    ctx.beginPath();
    ctx.moveTo(cx + S * x, cy - S * RIB_HALF_HEIGHT);
    ctx.quadraticCurveTo(cx + S * (x + bulge), cy, cx + S * x, cy + S * RIB_HALF_HEIGHT);
    ctx.stroke();
  }

  // 7. Cells: one fillRect per carved cell (plus a bright core when lit).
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
