# Design Document

## Overview

JACK is a one-switch pumpkin carver mounted under `apps/jack/`. Like RAPPING TABLE, it is a thin, pure-state application built entirely on the existing scan-kit (`kit/registry.ts`, `kit/scan-engine.ts`, `kit/switch.ts`) and contributes no new input handling. The app supplies rows/items in `row-column` mode, a pure carving-state module, and a canvas renderer that projects that state onto a `<canvas>`; `mountScanner` calls into the state module through each item's `run()`.

The design keeps the same split demonstrated by `apps/rapping-table`: a pure, DOM-free state module (`carve.ts`) holding `Carve_State` and its transitions (carve/uncarve, stencils, mode toggle, undo, light), unit- and property-tested with Vitest + fast-check; a pure geometry/layout module (`grid.ts`) deriving row/column/cell structure from `GRID_SIZE`; a canvas renderer (`render.ts`) that is a one-way projection from `Carve_State` to pixels, with no state of its own; and a thin `main.ts` that wires DOM elements, builds the `ScanRow[]`/`ScanAction[]` structure, and calls `mountScanner`. This satisfies Requirement 10 (state lives outside the canvas; canvas only renders).

Several requirements are visual-direction, DOM-geometry, timing, or browser-API-orchestration concerns with no meaningful "for all inputs" property (cell-overlay pixel alignment, re-render timing, canvas glow rendering, `toBlob`/anchor-click save flow, color contrast, font sizes, canvas sizing, absence of Ouija imagery). These are satisfied by fixed CSS/canvas drawing code and verified with unit/DOM tests or mock-based tests, not property-based tests, consistent with the workflow's guidance to skip PBT where it does not apply — the same treatment RAPPING TABLE's design gives its own static CSS requirements (10.1/10.2/10.4 there).

## Architecture

```mermaid
flowchart TB
    subgraph "apps/jack"
        main["main.ts<br/>(DOM wiring, rows/items, run() handlers)"]
        carve["carve.ts<br/>(pure: Carve_State, carveCell, applyStencil,<br/>toggleMode, undo, toggleLit, toSnapshot)"]
        grid["grid.ts<br/>(pure: GRID_SIZE, cellKey, parseCellKey,<br/>cellLabel, STENCILS)"]
        render["render.ts<br/>(pure projection: Carve_State -> canvas draw calls)"]
        overlay["overlay.ts<br/>(pure geometry: cell rect from canvas rect + r,c)"]
        html["index.html<br/>(Pumpkin_Canvas, Tools_Row rail, Grid_Row containers, CSS)"]
    end
    subgraph "kit (unchanged)"
        registry["registry.ts<br/>mountScanner, ScanRow, ScanAction"]
        engine["scan-engine.ts"]
        switchmod["switch.ts"]
    end

    html --> main
    main -->|"ScanRow[] (mode: 'row-column')"| registry
    registry --> engine
    registry --> switchmod
    main --> carve
    main --> grid
    main --> render
    main --> overlay
    carve --> grid
    render --> grid
```

- **`main.ts`** owns no business state itself; it holds the `Carve_State` returned by `carve.ts`'s `initCarveState()` in a closure variable, builds the 11 `ScanRow`s (`tools`, `grid-0`..`grid-9`) and their items from `grid.ts`'s derived structure, wires each item's `run()` to a `carve.ts` transition followed by a re-render via `render.ts`/`overlay.ts`, and calls `mountScanner({ mode: 'row-column', rows, screen: 'jack', snapshot: () => toSnapshot(state) })`. No `addEventListener` for pointer/mouse/touch/drag, no `draggable`, matching `kit/lint.test.ts`.
- **`carve.ts`** is pure and DOM-free: it owns `Carve_State` (`{ carved: Set<string>, mode: 'carve' | 'uncarve', lit: boolean, history: Set<string>[] }`) and every transition function. No imports from `main.ts`, no DOM, no canvas, no timers.
- **`grid.ts`** is pure and DOM-free: derives the number of Grid_Rows, items per row, and cell/stencil metadata from the single constant `GRID_SIZE`, so changing `GRID_SIZE` requires no other code change (Requirement 1.6).
- **`overlay.ts`** is pure: given the Pumpkin_Canvas's displayed bounding rect and `GRID_SIZE`, computes the CSS rect (left/top/width/height) for any cell or row, used by `main.ts` to position the transparent Cell_Overlay/Grid_Row elements. No DOM reads beyond the one rect passed in, so it is unit-testable without a real canvas.
- **`render.ts`** is a pure projection: given a `CanvasRenderingContext2D`-like drawing surface and a `Carve_State`, issues draw calls (fill background, fill orange pumpkin, punch dark/bright cells, optional glow halo). It reads nothing back from the canvas (Requirement 10.3) and holds no state between calls.

### Module boundaries (Requirement 10.1, 10.3)

| Module | DOM/canvas access | Exports |
| --- | --- | --- |
| `grid.ts` | none | `GRID_SIZE`, `cellKey`, `parseCellKey`, `cellLabel`, `EYES_STENCIL`, `MOUTH_STENCIL` |
| `carve.ts` | none | `CarveState`, `Mode`, `Snapshot`, `initCarveState`, `carveCell`, `applyStencil`, `toggleMode`, `undo`, `toggleLit`, `toSnapshot` |
| `overlay.ts` | none (pure geometry from a passed-in rect) | `cellRect`, `rowRect` |
| `render.ts` | writes to a passed-in drawing context only | `drawPumpkin` |
| `main.ts` | yes (DOM + canvas) | none (entry point) |

All sibling imports use explicit `.ts` extensions (`import { carveCell } from './carve.ts'`), per Requirement 2.4 and the existing kit/rapping-table convention.

## Components and Interfaces

### `grid.ts`

```ts
export const GRID_SIZE = 10;

export type CellKey = string; // "<r>-<c>"

export function cellKey(r: number, c: number): CellKey;
/** Returns null for a malformed key or any r/c outside 0..GRID_SIZE-1. */
export function parseCellKey(key: string): { r: number; c: number } | null;
/** "Row <r+1> column <c+1>" */
export function cellLabel(r: number, c: number): string;

export const EYES_STENCIL: readonly CellKey[];   // (2,3) (3,2) (3,3) (3,4) (2,6) (3,5) (3,6) (3,7)
export const MOUTH_STENCIL: readonly CellKey[];  // (5,2) (5,7) (6,2)..(6,7) (7,3)..(7,6)
```

- `cellKey`/`parseCellKey` are exact inverses for any in-range `(r, c)`, and `parseCellKey` rejects everything else (Requirement 4.8).
- `cellLabel` is the single source of truth for both the registered `ScanAction.label` and the visible text of each Cell_Item (Requirement 1.7).
- Grid_Row ids (`grid-0`..`grid-${GRID_SIZE - 1}`) and per-row Cell_Item ids/order are generated from `GRID_SIZE` by `main.ts` using a small `buildGridRows()`-style loop over `grid.ts`'s exports, not hard-coded, so Requirement 1.6 holds by construction.

### `carve.ts`

```ts
import { cellKey, parseCellKey, EYES_STENCIL, MOUTH_STENCIL } from './grid.ts';

export type Mode = 'carve' | 'uncarve';
export type CarveState = {
  carved: ReadonlySet<string>;
  mode: Mode;
  lit: boolean;
  history: ReadonlyArray<ReadonlySet<string>>;
};
export type Snapshot = { carved: string[]; lit: boolean; mode: Mode };

export function initCarveState(): CarveState; // { carved: new Set(), mode: 'carve', lit: false, history: [] }

/** Applies the current Mode to one Cell_Key. No-op (same reference semantics) if nothing changes. */
export function carveCell(state: CarveState, key: string): CarveState;

/** Unions the given stencil's cells into carved. No-op if already a subset. */
export function applyStencil(state: CarveState, stencilCells: readonly string[]): CarveState;

export function toggleMode(state: CarveState): CarveState;

/** Pops the last history entry and restores it, or returns state unchanged if history is empty. */
export function undo(state: CarveState): CarveState;

export function toggleLit(state: CarveState): CarveState;

/** carved sorted by row then column, de-duplicated (Set already guarantees this; sorting is explicit). */
export function toSnapshot(state: CarveState): Snapshot;
```

- `carveCell` validates the key with `grid.ts`'s `parseCellKey`; an invalid key always returns `state` unchanged (Requirement 4.8). A valid key that would not change `carved` (already carved in `carve` mode, already absent in `uncarve` mode) also returns `state` unchanged, with no history entry appended (Requirement 4.4) — this is the same object, so callers can use reference equality to detect "nothing happened" if desired, though the design does not depend on that.
- Every transition that actually changes `carved` appends the *previous* `carved` set to `history` as exactly one entry (Requirements 4.3, 5.5); every transition that does not change `carved` (no-op carve/uncarve, no-op stencil, mode toggle, light toggle, undo) leaves `history` untouched (Requirements 4.4, 5.6, 6.4, 7.7, 8.4).
- `toggleMode` and `toggleLit` only ever flip their own field; they are structurally identical one-line transitions and are covered by one shared "flip-and-leave-everything-else" property each (Requirements 6.1, 6.2, 6.4, 8.1, 8.4).
- `undo` restores `carved` to `history[history.length - 1]` and drops that entry; on empty `history` it returns `state` unchanged (Requirements 7.1–7.5, 7.7).
- `toSnapshot` never mutates `state`; it is a pure read producing a new plain object with exactly three keys, `carved` sorted ascending by row then column (Requirements 10.4–10.6).

### `overlay.ts`

```ts
export type Rect = { left: number; top: number; width: number; height: number };

/** Rect of cell (r, c) within `canvasRect`, for a GRID_SIZE x GRID_SIZE grid. */
export function cellRect(canvasRect: Rect, gridSize: number, r: number, c: number): Rect;

/** Bounding rect of Grid_Row r (all GRID_SIZE cells of that row). */
export function rowRect(canvasRect: Rect, gridSize: number, r: number): Rect;
```

- Pure arithmetic over a passed-in rect; `main.ts` calls `canvas.getBoundingClientRect()` and passes the result in, then positions each Cell_Overlay/Grid_Row element's inline `style.left/top/width/height` from the computed `Rect`. This isolates the only genuinely DOM-dependent input (the canvas's live display rect) from the geometry math, which is what Requirement 3's tolerances are about.
- When `canvasRect.width` or `canvasRect.height` is `0`, `main.ts` hides all overlay/row highlight elements instead of calling `cellRect`/`rowRect` (Requirement 3.7); `overlay.ts` itself does not need to special-case zero since it is never called in that state.

### `render.ts`

```ts
export type DrawTarget = Pick<CanvasRenderingContext2D, 'fillRect' | 'clearRect' | 'save' | 'restore'> & {
  canvas: { width: number; height: number };
  fillStyle: string;
  shadowColor?: string;
  shadowBlur?: number;
};

/** Draws background, pumpkin body, and carved/lit cells for `state` onto `ctx`. Reads nothing from `ctx`. */
export function drawPumpkin(ctx: DrawTarget, state: Pick<import('./carve.ts').CarveState, 'carved' | 'lit'>): void;
```

- `drawPumpkin` is a one-way projection: background → orange pumpkin body → each carved cell drawn dark (unlit) or bright with a glow halo (lit). It never reads canvas pixels back (Requirement 10.3) and takes no timer/animation dependency (Requirement 11.3), so calling it twice with the same `state` produces pixel-identical output (Requirement 8.5) — verified by a unit test comparing two `getImageData` snapshots in a real `<canvas>`, not a property test, since no input is varied for that specific assertion beyond what the carve properties already cover.
- `main.ts` calls `drawPumpkin` once after every state-changing transition and once after `overlay.ts` repositioning, satisfying the "redraw within 100 ms" requirement (10.2) by making redraw synchronous with the state change rather than polling.

### `main.ts`

- `state: CarveState`, held in a closure variable (Requirement 10.1), initialized via `initCarveState()`.
- `render()` calls `drawPumpkin(ctx, state)`, updates the `mode-toggle` item's visible text and `label` to `"Mode: Carve"`/`"Mode: Uncarve"` (Requirement 6.3), and repositions overlays via `overlay.ts` if the canvas rect changed.
- Row/item construction, built from `grid.ts`:
  - `tools` row: 7 fixed `ScanAction`s (`stencil-eyes`, `stencil-mouth`, `mode-toggle`, `undo`, `light`, `save`, `go-home`), each `run()` calling the matching `carve.ts` transition (or the save flow below) then `render()`; `go-home` instead calls the injected `navigate('../../' + location.search)` and changes no Carve_State.
  - `grid-0`..`grid-9` rows: built by looping `r` from `0` to `GRID_SIZE - 1`, each with 10 `cell-<r>-<c>` items whose `run()` calls `carveCell(state, cellKey(r, c))` then `render()`.
- Save flow (`save` item, Requirement 9): calls `canvas.toBlob(blob => ..., 'image/png')` exactly once; on a non-null blob, creates one object URL, a one-off anchor with `download="jack.png"`, calls `.click()` on it via script (no pointer handler involved), then revokes the URL; on `null`/thrown/unavailable `toBlob`, sets a status element's text to `"Could not save the pumpkin"` and performs none of the above. This is DOM/browser-API orchestration, not pure carve-state logic, and is tested with mocks (Requirement 9), not properties.
- `mountScanner({ mode: 'row-column', rows, screen: 'jack', snapshot: () => toSnapshot(state) })`.
- Unknown-id passthrough (Requirement 10.8): exactly as in RAPPING TABLE — `main.ts` adds no wrapper; `window.__knock.run(id)` for an unregistered id throws the kit's existing `Error('unknown action id: ' + id)` from `kit/registry.ts` unmodified, verified by an example test, since `kit/registry.test.ts` already proves this generally.

## Data Models

```ts
// Internal application state (outside the DOM/canvas)
type CarveState = {
  carved: ReadonlySet<string>;      // Cell_Keys, Requirement 10.1
  mode: 'carve' | 'uncarve';
  lit: boolean;
  history: ReadonlyArray<ReadonlySet<string>>;
};

// Returned by window.__knock.snapshot()
type Snapshot = {
  carved: string[]; // sorted by row asc, then column asc, no duplicates
  lit: boolean;
  mode: 'carve' | 'uncarve';
};
```

`Snapshot` is a pure projection of `CarveState` (drop `history`, convert `carved` to a sorted array) — it has exactly the three keys `carved`, `lit`, `mode` (Requirement 10.6) and is produced fresh on every call without mutating `CarveState` (Requirement 10.4).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Carving adds exactly the targeted cell

For all `CarveState`s with `mode = 'carve'` and all valid Cell_Keys `k` not in `carved`, `carveCell(state, k).carved` equals `carved ∪ {k}`, and the previous `carved` is appended to `history` as exactly one new entry.

**Validates: Requirements 4.1, 4.3**

### Property 2: Uncarving removes exactly the targeted cell

For all `CarveState`s with `mode = 'uncarve'` and all valid Cell_Keys `k` in `carved`, `carveCell(state, k).carved` equals `carved \ {k}`, and the previous `carved` is appended to `history` as exactly one new entry. (This also shows `uncarve` never adds a cell: the result is always a strict subset.)

**Validates: Requirements 4.2, 4.3, 4.5**

### Property 3: A no-op carve action changes nothing

For all `CarveState`s and valid Cell_Keys `k`, if `k` is already in `carved` (mode `carve`) or already absent from `carved` (mode `uncarve`), then `carveCell(state, k)` leaves `carved` and `history` unchanged. Applying the same carve action twice in a row to the same cell in the same mode produces, after the second application, the same `carved` and the same `history` length as after the first (idempotence: `f(f(x)) = f(x)`).

**Validates: Requirements 4.4, 4.7**

### Property 4: Invalid cell keys are rejected

For all `CarveState`s and all `(r, c)` pairs where `r` or `c` is not an integer in `0..GRID_SIZE-1`, `carveCell(state, cellKeyRaw(r, c))` leaves `carved` and `history` unchanged and throws nothing.

**Validates: Requirements 4.8**

### Property 5: Stencils only add carved cells, and only the stencil's cells

For all `CarveState`s and either `EYES_STENCIL` or `MOUTH_STENCIL`, `applyStencil(state, stencil).carved` equals `carved ∪ new Set(stencil)`, regardless of `mode`; `applyStencil` never removes a Cell_Key from `carved`; and `mode` and `lit` are left unchanged. If every cell of the stencil is already in `carved`, `carved` and `history` are unchanged; otherwise the previous `carved` is appended to `history` as exactly one entry. Applying the same stencil twice in a row produces, after the second application, the same `carved` and the same `history` length as after the first.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8**

### Property 6: Mode toggling flips the mode and nothing else

For all `CarveState`s, `toggleMode(state).mode` is `'uncarve'` when `mode` was `'carve'` and `'carve'` when `mode` was `'uncarve'`; `carved`, `history`, and `lit` are unchanged; and toggling twice in a row restores the original `mode` (round trip).

**Validates: Requirements 6.1, 6.2, 6.4, 6.5**

### Property 7: Light toggling flips `lit` and nothing else

For all `CarveState`s, including one with an empty `carved`, `toggleLit(state).lit` is the logical negation of `lit`; `carved`, `history`, and `mode` are unchanged; and toggling twice in a row restores the original `lit` (round trip).

**Validates: Requirements 8.1, 8.4, 8.6**

### Property 8: Undo exactly reverses the most recent changing action

For all `CarveState`s with a non-empty `history`, `undo(state).carved` equals the last entry of `history`, the resulting `history` has one fewer entry (the last one removed), and `mode`/`lit` are unchanged. For a `CarveState` with an empty `history`, `undo(state)` equals `state` exactly (no error, no change), and `undo` never appends a `history` entry in either case.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7**

### Property 9: `n` changing carve operations followed by `n` undos is a round trip

For all initial `CarveState`s and all sequences of `n ≥ 1` changing carve/uncarve/stencil operations (each one guaranteed to change `carved`, applied in order), applying the same `n` operations and then calling `undo` `n` times restores the original `carved` exactly and leaves `history` with the same length it had before the sequence started (typically empty, when starting from `initCarveState()`).

**Validates: Requirements 7.6**

### Property 10: Snapshot never mutates state and has exactly the right shape

For all `CarveState`s, calling `toSnapshot(state)` twice in a row returns two deep-equal `Snapshot` objects, leaves `state.carved`, `state.mode`, `state.lit`, and `state.history` unchanged, and each returned `Snapshot` is a plain object with exactly the keys `carved`, `lit`, `mode`.

**Validates: Requirements 10.4, 10.6**

### Property 11: Snapshot's `carved` list is sorted and de-duplicated

For all `CarveState`s (built from any finite set of valid Cell_Keys), `toSnapshot(state).carved` contains no duplicate Cell_Keys and is sorted ascending first by row number then by column number — for every adjacent pair `(a, b)` in the array, `a`'s row is less than `b`'s row, or the rows are equal and `a`'s column is less than `b`'s column.

**Validates: Requirements 10.5**

### Property 12: `Snapshot` survives a JSON round trip

For all valid `Snapshot` values (as produced by `toSnapshot` on arbitrary reachable `CarveState`s), `JSON.parse(JSON.stringify(snapshot))` is deep-equal to `snapshot`.

**Validates: Requirements 10.9**

### Property 13: `run(id)` and a simulated Press produce the same resulting snapshot

For all registered action ids and all reachable starting `CarveState`s, calling `window.__knock.run(id)` and, from the same starting state, directly invoking that item's `run()` as the kit would on a Press selection, leave `toSnapshot(state)` equal afterwards.

**Validates: Requirements 10.7**

### Reflection on Property Redundancy

The initial pass over the acceptance criteria produced several properties that either restated each other or were strict subsets of a more general statement:

- 4.5 ("uncarve never adds a cell") and 4.6 ("carve never removes a cell") are direct corollaries of the exact single-element set algebra already stated in Properties 1 and 2 (`carved ∪ {k}` can only grow by one; `carved \ {k}` can only shrink by one); they are not separate properties.
- 4.7 (repeat same action is idempotent) and the "no-op action" half of 4.4 are the same underlying fact — applying a carve action that would not change `carved` is a no-op, and applying any carve action twice is just "apply once, then apply a no-op" — merged into **Property 3**.
- 5.3 (stencil always superset), 5.4 (stencil removes nothing), and 5.8 (stencil leaves mode unchanged) are all direct consequences of the union formula `carved ∪ new Set(stencil)` stated once in **Property 5**; 5.6 (fully-already-carved case) and 5.7 (repeat stencil is idempotent) are the same "no-op when nothing new to add" fact as 4.4/4.7's pattern, applied to stencils, and folded into the same property.
- 6.4 (mode toggle leaves carved/history unchanged) is folded into **Property 6** rather than kept separate, since it is one more field-level assertion about the same single transition already under test; 6.5 (double-toggle round trip) is kept explicit inside the same property per the workflow's "always test a round trip" guidance for invertible operations, rather than spun out as its own property, since it needs no new generator.
- 8.4 (light toggle leaves carved/history/mode unchanged) and 8.6 (works from an empty `carved`) are folded into **Property 7** the same way 6.4 was folded into Property 6 — 8.6 requires no special case, since an empty set is simply one value the generator for `carved` already produces.
- 7.2 ("undo restores the set from immediately before the last changing action") is the same claim as 7.1 ("undo restores the last `history` entry"), since by construction the last `history` entry *is* the set held immediately before the last changing action; not a separate property. 7.3 (mode/lit unchanged) and 7.7 (no new history entry) are additional field-level assertions about the one `undo` transition and are folded into **Property 8** rather than split out. 7.5 (history length decreases by 1, or stays 0) is implied directly by 7.1's "remove the last entry" / 7.4's "empty is a no-op" and is not restated separately.
- 7.6 (the `n`-steps-then-`n`-undos round trip) is deliberately kept as its own property (**Property 9**) rather than folded into Property 8, because it is a genuinely different claim — a multi-step round trip over a *sequence* of operations, not a single-step invariant — and is the strongest, most general form of "undo restores the previous state exactly" requested for this design; Property 8 is still needed on its own because it also covers the base case (empty history) that a sequence-based property with `n ≥ 1` does not exercise.
- 10.5 (sorted/deduplicated) and 10.6 (exact key shape) are both about the shape of `toSnapshot`'s return value but test different things (ordering/uniqueness of `carved`'s contents vs. the object's own key set) and are kept as separate properties (**Property 10** for shape/purity, **Property 11** for the `carved` ordering) rather than merged, to keep each property's generator and assertion focused.
- 10.4 ("snapshot reflects state, doesn't modify it") is split from 10.6 ("exact keys") only in that 10.4's "doesn't modify" half and 10.6's "exact keys" half are genuinely independent claims about the same function; both are stated together in **Property 10** since they share the same generator and call pattern, while the "reflects current state" half of 10.4 is what **Property 13** independently verifies at the `run()`/Press-equivalence level.

No property was dropped outright; every testable acceptance criterion maps onto exactly one of Properties 1–13 above.

## Error Handling

- **Invalid Cell_Key**: `carveCell` treats an out-of-range or malformed key as data, not an exception — `grid.ts`'s `parseCellKey` returns `null`, and `carveCell` short-circuits to returning `state` unchanged (Requirement 4.8). No error is ever thrown from `carve.ts`.
- **Unknown action id**: `main.ts` adds no validation of its own; `window.__knock.run(id)` for an id outside the 107 registered actions throws the kit's existing `Error('unknown action id: ' + id)` from `kit/registry.ts` unmodified (Requirement 10.8). Verified by an example test, not a property, since `kit/registry.test.ts` already proves this generally for the registry.
- **Save failure**: `canvas.toBlob` delivering `null`, being unavailable, or throwing are all treated as the same "could not save" outcome — caught/checked in `main.ts`'s save handler, which sets the status message to `"Could not save the pumpkin"`, creates no object URL, triggers no download, and leaves `CarveState` untouched (Requirement 9.5). A later successful save clears that message (Requirement 9.6). Tested with mock-based unit tests covering both the success and each failure branch as concrete examples, not with PBT, since the input space here is a handful of discrete browser-API outcomes rather than a wide data domain.
- **Zero-size canvas**: `main.ts` checks the Pumpkin_Canvas's displayed width/height before calling `overlay.ts`; at `0` in either dimension it hides all Cell_Overlay/Grid_Row highlight elements and leaves scan state untouched, resuming realignment once both dimensions are non-zero (Requirement 3.7). This is a DOM/layout branch, not exercised by the pure-state property tests.

## Testing Strategy

**Unit tests** (Vitest, run via `npm test`, no watch mode) cover concrete examples, structural facts, and DOM/browser-API orchestration that don't vary meaningfully with generated input, following the same split used in `kit/registry.test.ts` and `apps/rapping-table`:

- Row/registration structure: row order (`tools`, `grid-0`..`grid-9`), fixed tool ids/labels/order (Requirement 1.3), 107-id unique action list with every id inside the Tools_Row or a Grid_Row (Requirements 1.2, 1.5), `mode: 'row-column'` and `screen: 'jack'` passed to `mountScanner` (Requirements 1.1, 2.5).
- `grid.ts` structural facts for a couple of concrete `GRID_SIZE` values (10 and at least one other, e.g. 4, via a parametrized builder) to demonstrate Requirement 1.6's "changing `GRID_SIZE` requires no other code change" without needing a property over arbitrary grid sizes.
- Cell overlay/row geometry (`overlay.ts`): example-based tests with fixed canvas rects checking the 1px tolerance math for corner/edge/mid cells and full-row bounding boxes (Requirements 3.1, 3.2, 3.6), a zero-size-canvas case (Requirement 3.7), and a resize case asserting realignment (Requirement 3.5) — these are layout/DOM concerns, not PBT.
- `render.ts`: a unit test calling `drawPumpkin` twice with the same `lit: true` state and comparing two canvas snapshots for pixel equality (Requirement 8.5); example tests for the lit/unlit visual branches (Requirements 8.2, 8.3) using a fake 2D context recording calls.
- Save flow (`main.ts`): mock-based tests for `toBlob` succeeding (verifies one `createObjectURL`, one anchor click with `download="jack.png"`, one `revokeObjectURL`) and each failure mode (`null`, throw, missing `toBlob`) showing the exact status message and no download side effects (Requirements 9.1–9.7).
- Mode-toggle/light-toggle visible text and `label` updates reflected on the DOM element itself (Requirement 6.3), checked with a fake-DOM fixture (mirroring `kit/registry.test.ts`'s `installFakeDom`), not a property.
- Unknown-id passthrough: `window.__knock.run('nope')` throws (Requirement 10.8).
- CSS/style facts that are fixed values, not functions of input (orange hue range, contrast ratios, font sizes ≥ 32px, highlight border ≥ 6px, canvas filling the page height beside the tool rail (Requirement 12.6 as amended: rail in landscape, top row in portrait), absence of Ouija-related text/graphics): checked by reading computed/declared style values and page text content, per Requirement 12.
- `kit/lint.test.ts` already scans all of `apps/` recursively, so Jack's absence of pointer/mouse/touch/drag handlers and `draggable` is covered automatically once the files exist (Requirement 2.2) — no new lint test needed.

**Property tests** (Vitest + `fast-check`, already a devDependency — no new dependency added) implement each of Properties 1–13 above as a single property-based test per property, each run with a minimum of 100 iterations (`{ numRuns: 100 }`) and each tagged in a comment immediately above the `it(...)` block, matching the pattern already used in `apps/rapping-table/sentence.test.ts`:

```ts
// Feature: jack, Property 8: Undo exactly reverses the most recent changing action
it('Property 8: undo restores the previous carved set exactly', () => {
  fc.assert(
    fc.property(carveStateArb, (state) => {
      const after = undo(state);
      if (state.history.length === 0) {
        expect(after).toEqual(state);
      } else {
        const last = state.history[state.history.length - 1];
        expect(after.carved).toEqual(last);
        expect(after.history.length).toBe(state.history.length - 1);
      }
      expect(after.mode).toBe(state.mode);
      expect(after.lit).toBe(state.lit);
    }),
    { numRuns: 100 },
  );
});
```

Generators needed (all colocated in `carve.test.ts` / a small shared `*.arb.ts` helper, mirroring `apps/rapping-table/sentence.test.ts`'s inline generators):
- `cellKeyArb`: `fc.tuple(fc.integer({ min: 0, max: GRID_SIZE - 1 }), fc.integer({ min: 0, max: GRID_SIZE - 1 })).map(([r, c]) => cellKey(r, c))` — only valid keys, for the happy-path carve/uncarve properties.
- `invalidCellArb` (Property 4): pairs where at least one of `r, c` is negative, `>= GRID_SIZE`, or non-integer (e.g. `fc.double()` filtered to exclude the valid integer range), mapped through a raw (unchecked) key-string builder rather than `grid.ts`'s own `cellKey`.
- `carvedSetArb`: `fc.uniqueArray(cellKeyArb, { maxLength: 20 }).map(a => new Set(a))` — small random carved sets, including the empty set.
- `carveStateArb`: builds a full `CarveState` from `carvedSetArb`, `fc.constantFrom('carve', 'uncarve')`, `fc.boolean()`, and a short `fc.array` of prior `carvedSetArb` values for `history`.
- `changingOpArb` (Property 9): an operation generator that only yields operations guaranteed to change `carved` from a given state (a carve of a not-yet-carved cell, an uncarve of a carved cell, or a stencil with at least one new cell), used with `fc.array(..., { minLength: 1 })` to build the `n`-step sequence.
- `snapshotArb` (Property 12): derived by running `toSnapshot` over values from `carveStateArb`, rather than generated independently, so every generated `Snapshot` is one the app could actually produce.

Property tests exercise `carve.ts` and `grid.ts` directly wherever possible (pure, DOM-free, fast); Property 13 (the `run(id)`/Press-equivalence check) is the one property that needs the mounted app, and uses the same fake-DOM fixture `kit/registry.test.ts` already relies on to call `window.__knock.run(id)` and compare against directly invoking the corresponding item's `run()` from a cloned starting state.

All new test and source files import sibling modules with explicit `.ts` extensions, matching the repository-wide convention, and no new runtime or dev dependency is introduced (`fast-check`, `vitest`, `vite`, `typescript` already cover every testing and build need per `package.json`).
