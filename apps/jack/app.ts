// DOM wiring for JACK. CarveState lives in a closure; render projects it to the canvas and DOM.
import { mountScanner } from '../../kit/registry.ts';
import type { ScanAction, ScanRow, Scanner } from '../../kit/registry.ts';
import {
  applyStencil,
  carveCell,
  initCarveState,
  toggleLit,
  toggleMode,
  toSnapshot,
  undo,
} from './carve.ts';
import type { CarveState } from './carve.ts';
import { EYES_STENCIL, GRID_SIZE, MOUTH_STENCIL, cellKey, cellLabel } from './grid.ts';
import { cellRect, pumpkinBody, rowRect } from './overlay.ts';
import type { Rect } from './overlay.ts';
import { drawPumpkin } from './render.ts';
import type { DrawTarget } from './render.ts';

export const SAVE_FAILED_TEXT = 'Could not save the pumpkin';
export const TOOLS_ROW_ID = 'tools';

export type CanvasLike = {
  /** Bitmap size in canvas px. */
  width?: number;
  height?: number;
  getContext?: (kind: '2d') => unknown;
  toBlob?: (callback: (blob: Blob | null) => void, type?: string) => void;
  getBoundingClientRect?: () => Rect | { left: number; top: number; width: number; height: number };
};

export type AnchorLike = { href: string; download: string; click: () => void };

export type UrlLike = {
  createObjectURL: (blob: Blob) => string;
  revokeObjectURL: (url: string) => void;
};

export type JackDeps = {
  document: Document;
  url: UrlLike;
  /** Defaults to the element with id "pumpkin". */
  canvas?: CanvasLike;
  /** Defaults to the element with id "tools". */
  tools?: HTMLElement;
  /** Defaults to the element with id "overlay". */
  overlay?: HTMLElement;
  /** Defaults to the element with id "status". */
  status?: HTMLElement;
  /** Defaults to document.createElement('a'). */
  createAnchor?: () => AnchorLike;
  /** Called with the Home link; main.ts passes location.assign. Defaults to doing nothing. */
  navigate?: (href: string) => void;
};

/** Current `location.search`, or '' when there is no location. */
function currentSearch(): string {
  try {
    return String((globalThis as { location?: { search?: unknown } }).location?.search ?? '');
  } catch {
    return '';
  }
}

export type Jack = {
  scanner: Scanner;
  rows: ScanRow[];
};

function byId(doc: Document, id: string): HTMLElement {
  const el = doc.querySelector(`[id="${id}"]`) as HTMLElement | null;
  if (!el) throw new Error(`jack: missing element #${id}`);
  return el;
}

function modeText(state: CarveState): string {
  return state.mode === 'carve' ? 'Mode: Carve' : 'Mode: Uncarve';
}

function rectOf(el: unknown): Rect | null {
  try {
    const fn = (el as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    if (typeof fn !== 'function') return null;
    const r = fn.call(el) as Rect;
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  } catch {
    return null;
  }
}

/** Canvas bitmap size in canvas px, from the canvas or its 2d context; null if unknown. */
function canvasPx(canvas: CanvasLike, ctx: DrawTarget | null, key: 'width' | 'height'): number | null {
  for (const src of [canvas, ctx?.canvas]) {
    try {
      const v = (src as { width?: unknown; height?: unknown } | undefined)?.[key];
      if (typeof v === 'number' && v > 0) return v;
    } catch {
      // guarded stand-ins may throw on unknown members
    }
  }
  return null;
}

function px(n: number): string {
  return `${Math.round(n * 100) / 100}px`;
}

function place(el: HTMLElement, r: Rect): void {
  el.removeAttribute('hidden');
  el.setAttribute(
    'style',
    `left:${px(r.left)};top:${px(r.top)};width:${px(r.width)};height:${px(r.height)};`,
  );
}

function hide(el: HTMLElement): void {
  el.setAttribute('hidden', '');
  el.setAttribute('style', 'display:none;');
}

export function mountJack(deps: JackDeps): Jack {
  const doc = deps.document;
  const canvas: CanvasLike = deps.canvas ?? (byId(doc, 'pumpkin') as unknown as CanvasLike);
  const tools = deps.tools ?? byId(doc, 'tools');
  const overlay = deps.overlay ?? byId(doc, 'overlay');
  const status = deps.status ?? byId(doc, 'status');

  let ctx: DrawTarget | null = null;
  try {
    ctx = (canvas.getContext?.('2d') as DrawTarget | null | undefined) ?? null;
  } catch {
    ctx = null;
  }

  let state: CarveState = initCarveState();

  type GridRow = { row: ScanRow; r: number; cells: { el: HTMLElement; c: number }[] };
  const gridRows: GridRow[] = [];
  let modeAction: ScanAction | null = null;

  function layoutOverlays(): void {
    const cr = rectOf(canvas);
    if (!cr || !(cr.width > 0) || !(cr.height > 0)) {
      for (const g of gridRows) {
        hide(g.row.element);
        for (const cell of g.cells) hide(cell.el);
      }
      return;
    }
    const origin = rectOf(overlay) ?? { left: 0, top: 0, width: 0, height: 0 };
    // Same body geometry the renderer draws with (in canvas px), scaled to the
    // canvas display size in CSS px (Requirement 3.1).
    const pxW = canvasPx(canvas, ctx, 'width') ?? cr.width;
    const pxH = canvasPx(canvas, ctx, 'height') ?? cr.height;
    const body = pumpkinBody(pxW, pxH);
    const sx = cr.width / pxW;
    const sy = cr.height / pxH;
    const rel: Rect = {
      left: cr.left - origin.left + body.left * sx,
      top: cr.top - origin.top + body.top * sy,
      width: body.width * sx,
      height: body.height * sy,
    };
    for (const g of gridRows) {
      const rr = rowRect(rel, GRID_SIZE, g.r);
      place(g.row.element, rr);
      for (const cell of g.cells) {
        const cellBox = cellRect(rel, GRID_SIZE, g.r, cell.c);
        place(cell.el, {
          left: cellBox.left - rr.left,
          top: cellBox.top - rr.top,
          width: cellBox.width,
          height: cellBox.height,
        });
      }
    }
  }

  function render(): void {
    if (ctx) drawPumpkin(ctx, state);
    // The page background follows the canvas background in the same frame.
    if (doc.body) doc.body.dataset.lit = state.lit ? 'true' : 'false';
    if (modeAction) {
      const text = modeText(state);
      modeAction.label = text;
      modeAction.element.textContent = text;
    }
    layoutOverlays();
  }

  function makeAction(
    id: string,
    label: string,
    run: () => void,
    parent: HTMLElement,
  ): ScanAction {
    const element = doc.createElement('div');
    element.textContent = label;
    parent.appendChild(element);
    return { id, label, element, run };
  }

  function apply(next: (s: CarveState) => CarveState): () => void {
    return () => {
      state = next(state);
      render();
    };
  }

  function makeAnchor(): AnchorLike {
    return deps.createAnchor ? deps.createAnchor() : (doc.createElement('a') as unknown as AnchorLike);
  }

  function setStatus(text: string): void {
    status.textContent = text;
  }

  function save(): void {
    let done = false;
    const fail = (): void => setStatus(SAVE_FAILED_TEXT);
    const onBlob = (blob: Blob | null): void => {
      if (done) return;
      done = true;
      if (blob === null || blob === undefined) {
        fail();
        return;
      }
      let url: string;
      try {
        url = deps.url.createObjectURL(blob);
      } catch {
        fail();
        return;
      }
      try {
        const a = makeAnchor();
        a.href = url;
        a.download = 'jack.png';
        a.click();
        setStatus('');
      } catch {
        fail();
      } finally {
        try {
          deps.url.revokeObjectURL(url);
        } catch {
          // nothing to do: the download already happened or failed.
        }
      }
    };
    if (typeof canvas.toBlob !== 'function') {
      fail();
      return;
    }
    try {
      canvas.toBlob(onBlob, 'image/png');
    } catch {
      if (!done) {
        done = true;
        fail();
      }
    }
  }

  const rows: ScanRow[] = [];

  const toolsRow: ScanRow = { id: TOOLS_ROW_ID, element: tools, items: [] };
  const toolDefs: { id: string; label: string; run: () => void }[] = [
    { id: 'stencil-eyes', label: 'Eyes', run: apply((s) => applyStencil(s, EYES_STENCIL)) },
    { id: 'stencil-mouth', label: 'Mouth', run: apply((s) => applyStencil(s, MOUTH_STENCIL)) },
    { id: 'mode-toggle', label: modeText(state), run: apply(toggleMode) },
    { id: 'undo', label: 'Undo', run: apply(undo) },
    { id: 'light', label: 'Light', run: apply(toggleLit) },
    { id: 'save', label: 'Save', run: save },
    // Last tool: back to Home, keeping ?dwell. Changes no Carve_State.
    { id: 'go-home', label: 'Home', run: () => deps.navigate?.('../../' + currentSearch()) },
  ];
  for (const t of toolDefs) {
    const action = makeAction(t.id, t.label, t.run, tools);
    if (t.id === 'mode-toggle') modeAction = action;
    toolsRow.items.push(action);
  }
  rows.push(toolsRow);

  for (let r = 0; r < GRID_SIZE; r++) {
    const element = doc.createElement('div');
    overlay.appendChild(element);
    const row: ScanRow = { id: `grid-${r}`, element, items: [] };
    const grid: GridRow = { row, r, cells: [] };
    for (let c = 0; c < GRID_SIZE; c++) {
      const key = cellKey(r, c);
      const action = makeAction(
        `cell-${r}-${c}`,
        cellLabel(r, c),
        apply((s) => carveCell(s, key)),
        element,
      );
      row.items.push(action);
      grid.cells.push({ el: action.element, c });
    }
    gridRows.push(grid);
    rows.push(row);
  }

  render();

  // Realign overlays when the canvas is resized (no timers, no animation frames).
  const RO = (globalThis as { ResizeObserver?: new (cb: () => void) => { observe(el: unknown): void } })
    .ResizeObserver;
  // The overlay is observed too, so a stage width change realigns even when the canvas size does not change.
  if (typeof RO === 'function' && typeof (canvas as { nodeType?: unknown }).nodeType === 'number') {
    const ro = new RO(() => layoutOverlays());
    ro.observe(canvas);
    ro.observe(overlay);
  }

  const scanner = mountScanner({
    mode: 'row-column',
    rows,
    screen: 'jack',
    snapshot: () => toSnapshot(state),
  });

  return { scanner, rows };
}
