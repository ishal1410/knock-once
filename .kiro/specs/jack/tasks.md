# Implementation Plan: JACK

## Overview

Implement the one-switch pumpkin carver in `apps/jack/` as TypeScript on top of the existing scan-kit. The work is split into pure modules (`grid.ts`, `carve.ts`, `overlay.ts`), a canvas projection (`render.ts`), a DOM wiring module (`app.ts`, called by the entry `main.ts`) and static markup/CSS (`index.html`). Tests use Vitest and fast-check (already installed) and the existing `kit/test/fake-dom.ts` fixture. Sibling imports use explicit `.ts` extensions. No new dependency is added. Every task, including tests, is required.

`app.ts` exports `mountJack(deps)` so tests can inject a fake document, a fake canvas, and fake download objects. `main.ts` only passes `window` and `document` values into it. This keeps the design's module boundaries: pure modules have no DOM, and `main.ts` stays a thin entry point. `apps/jack/index.html` and `apps/jack/main.ts` already exist as placeholders and are rewritten here.

## Tasks

- [x] 1. Pure grid and carve-state modules
  - [x] 1.1 Create `apps/jack/grid.ts`
    - Export `GRID_SIZE = 10`, `CellKey`, `cellKey(r, c)`, `parseCellKey(key)`, `cellLabel(r, c)`, `EYES_STENCIL`, and `MOUTH_STENCIL`
    - `parseCellKey` returns `null` for malformed keys and for any row or column that is not an integer from 0 to `GRID_SIZE - 1`
    - `cellLabel(r, c)` returns `"Row <r+1> column <c+1>"`
    - Stencil cells are exactly the sets in the requirements Introduction
    - _Requirements: 1.6, 1.7, 4.8, 5.1, 5.2_

  - [x] 1.2 Create `apps/jack/carve.ts`
    - Export `Mode`, `CarveState`, `Snapshot`, `initCarveState`, `carveCell`, `applyStencil`, `toggleMode`, `undo`, `toggleLit`, and `toSnapshot` as pure functions with no DOM, canvas, or timer access
    - `carveCell` returns the same state for an invalid key or a change-free action, and otherwise appends the previous `carved` set to `history` as one entry
    - `applyStencil` unions the cells in regardless of mode and appends one history entry only when `carved` changes
    - `undo` restores the last history entry and drops it, and returns the state unchanged on empty history; `toggleMode` and `toggleLit` flip only their own field
    - `toSnapshot` returns a fresh object with exactly `carved` (sorted by row, then column), `lit`, and `mode`, and never mutates the state
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 6.1, 6.2, 6.4, 6.5, 7.1, 7.2, 7.3, 7.4, 7.5, 7.7, 8.1, 8.4, 10.1, 10.4, 10.5, 10.6, 10.10, 11.1, 11.3, 11.4_

  - [x] 1.3 Write unit tests for `grid.ts` in `apps/jack/grid.test.ts`
    - `cellKey` and `parseCellKey` are inverses for in-range cells; `parseCellKey` rejects out-of-range, non-integer, and malformed keys
    - `cellLabel(0, 0)` is `"Row 1 column 1"` and `cellLabel(9, 9)` is `"Row 10 column 10"`; labels are 1 to 40 characters
    - Stencil contents match the requirements tables (8 eyes cells, 12 mouth cells), and every stencil key parses
    - _Requirements: 1.6, 1.7, 4.8, 5.1, 5.2_

  - [x] 1.4 Write property tests for carve and uncarve in `apps/jack/carve.test.ts`
    - Define the shared generators `cellKeyArb`, `carvedSetArb`, and `carveStateArb` as described in the design
    - **Property 1: Carving adds exactly the targeted cell**
    - **Validates: Requirements 4.1, 4.3, 4.6**
    - **Property 2: Uncarving removes exactly the targeted cell, so uncarve never adds a cell**
    - **Validates: Requirements 4.2, 4.3, 4.5**
    - **Property 3: A no-op carve action changes nothing, and repeating an action is idempotent**
    - **Validates: Requirements 4.4, 4.7**
    - Each property is its own `it(...)` with `{ numRuns: 100 }` and a `// Feature: jack, Property N` comment

  - [x] 1.5 Write property tests for invalid keys and stencils in `apps/jack/carve.test.ts`
    - **Property 4: Invalid cell keys are rejected without error**
    - **Validates: Requirements 4.8**
    - **Property 5: Stencils only add carved cells, and only the stencil's cells**
    - Assert the union formula in both modes, that nothing is removed, that `mode` and `lit` are unchanged, one history entry only when `carved` changes, and that applying a stencil twice equals applying it once
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8**

  - [x] 1.6 Write property tests for mode, light, and undo in `apps/jack/carve.test.ts`
    - **Property 6: Mode toggling flips the mode and nothing else, and toggling twice is a round trip**
    - **Validates: Requirements 6.1, 6.2, 6.4, 6.5**
    - **Property 7: Light toggling flips `lit` and nothing else, including from an empty carved set**
    - **Validates: Requirements 8.1, 8.4, 8.6**
    - **Property 8: Undo restores the previous carved set exactly, and is a no-op on empty history**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5, 7.7**

  - [x] 1.7 Write the undo round-trip property test in `apps/jack/carve.test.ts`
    - Add the `changingOpArb` generator (carve of an uncarved cell, uncarve of a carved cell, or a stencil with a new cell)
    - **Property 9: n changing operations followed by n undos restore the initial carved set and history length**
    - **Validates: Requirements 7.6**

  - [x] 1.8 Write property tests for snapshot in `apps/jack/carve.test.ts`
    - **Property 10: Snapshot never mutates state and has exactly the keys `carved`, `lit`, `mode`**
    - **Validates: Requirements 10.4, 10.6**
    - **Property 11: Snapshot's `carved` list is sorted by row then column and has no duplicates**
    - **Validates: Requirements 10.5**
    - **Property 12: Snapshot survives a JSON round trip**
    - **Validates: Requirements 10.9**
    - Add a unit test that `toSnapshot(initCarveState())` equals `{ carved: [], lit: false, mode: 'carve' }`
    - _Requirements: 10.10_

- [x] 2. Overlay geometry and canvas rendering
  - [x] 2.1 Create `apps/jack/overlay.ts`
    - Export `Rect`, `cellRect(canvasRect, gridSize, r, c)`, and `rowRect(canvasRect, gridSize, r)` as pure arithmetic
    - Each Cell_Overlay rect is at least 1 px wide and tall, and the row rect spans the first to the last cell of the row
    - _Requirements: 1.6, 3.1, 3.2, 3.6_

  - [x] 2.2 Write unit tests for `overlay.ts` in `apps/jack/overlay.test.ts`
    - Fixed canvas rects at widths 320, 1280, and 3840; check corner, edge, and middle cells and full-row boxes within 1 px
    - Check a grid size other than 10 (for example 4) yields N rows and N cells per row
    - _Requirements: 1.6, 3.1, 3.2, 3.5, 3.6_

  - [x] 2.3 Create `apps/jack/render.ts`
    - Export `DrawTarget` and `drawPumpkin(ctx, state)` as a one-way projection that reads nothing from the canvas and uses no timer or animation frame
    - Draw a dark background, an orange pumpkin body (hue 20 to 35, saturation at least 80%, lightness 40% to 60%), dark openings for carved cells when unlit, and bright candle-glow cells with a glow halo extending past the outline when lit
    - Derive cell geometry from `GRID_SIZE`
    - _Requirements: 1.6, 8.2, 8.3, 8.5, 10.2, 10.3, 11.3, 12.1_

  - [x] 2.4 Write unit tests for `render.ts` in `apps/jack/render.test.ts`
    - Use a fake 2D context that records calls
    - Lit state draws bright cells and a halo; unlit state draws dark cells and no halo; the lit halo also draws when `carved` is empty
    - Two calls with the same state produce identical call lists, and the context is never read back
    - _Requirements: 8.2, 8.3, 8.5, 8.6, 10.3_

- [x] 3. Markup, styling, and app wiring
  - [x] 3.1 Rewrite `apps/jack/index.html`
    - Add the Tools_Row container, the stage with the Pumpkin_Canvas and an overlay layer for Grid_Row and Cell_Overlay elements, and a status element
    - CSS: near-black page background (relative luminance at most 0.05); tool labels and status text at least 32 px with at least 7:1 contrast; `[data-scan-active="true"]` highlight with an outline of at least 6 px in a yellow-orange colour (hue 40 to 55, lightness at least 60%); transparent overlays
    - The canvas fills the page height beside the Tools_Row (a vertical rail in landscape, a top row in portrait; Requirement 12.6 as amended) so 1280x720 shows no scrollbar
    - No planchette, letter-board, or Ouija text or graphics
    - Load `main.ts` as a module
    - _Requirements: 3.3, 3.4, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_

  - [x] 3.2 Create `apps/jack/app.ts` with `mountJack(deps)`
    - Hold `CarveState` in a closure variable; `render` calls `drawPumpkin`, updates the `mode-toggle` text and label, and repositions overlays from `overlay.ts`
    - Build the `tools` row (`stencil-eyes`, `stencil-mouth`, `mode-toggle`, `undo`, `light`, `save`) and `grid-0`..`grid-<GRID_SIZE-1>` rows with `cell-<r>-<c>` items by looping over `GRID_SIZE`, using `cellLabel` for labels
    - Each `run()` applies exactly one `carve.ts` transition and then renders
    - Save flow: call `canvas.toBlob` once with `image/png`; on a non-null blob create one object URL, click an anchor with `download="jack.png"` once, and revoke the URL once; on `null`, a throw, or a missing `toBlob`, show `"Could not save the pumpkin"` with no URL or download; clear the message on a later success; never change `CarveState`
    - When the canvas display width or height is zero, hide all overlay and row highlights and keep scan state unchanged
    - Call `mountScanner({ mode: 'row-column', rows, screen: 'jack', snapshot: () => toSnapshot(state) })` and leave dwell and refractory to the registry
    - Register every selectable element through the registry; add no pointer, mouse, touch, or drag listener and no `draggable`; do not wrap `run(id)`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.3, 2.5, 2.6, 2.7, 3.1, 3.2, 3.5, 3.7, 4.1, 4.2, 5.1, 5.2, 6.3, 6.6, 8.1, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 10.1, 10.2, 10.7, 10.8, 11.1, 11.2_

  - [x] 3.3 Replace `apps/jack/main.ts` with the thin entry point
    - Import `mountJack` from `./app.ts` and call it with `document`, `window`, `URL`, and the canvas lookup
    - _Requirements: 2.4, 10.1_

- [x] 4. Wiring tests
  - [x] 4.1 Write structure and API unit tests in `apps/jack/app.test.ts`
    - Use `kit/test/fake-dom.ts` and a fake canvas
    - Row order (`tools`, then `grid-0`..`grid-9`), the 6 tool ids in order, 10 cells per grid row in column order, 106 unique action ids, non-empty labels of 1 to 40 characters equal to the visible text, `screen === 'jack'`, `mode: 'row-column'`
    - `run('nope')` throws `unknown action id: nope` and leaves the snapshot unchanged
    - Mode toggle shows `"Mode: Carve"` at start and updates both text and label on toggle
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 2.3, 2.5, 6.3, 6.6, 10.8, 10.10_

  - [x] 4.2 Write the run-equals-press property test in `apps/jack/app.test.ts`
    - **Property 13: `run(id)` and a simulated Press produce the same resulting snapshot**
    - Generate sequences of registered ids; compare the snapshot after `window.__knock.run(id)` with the snapshot after invoking the item's own `run()` from the same starting state
    - **Validates: Requirements 10.7**

  - [x] 4.3 Write save-flow tests in `apps/jack/app.test.ts`
    - Success: one `toBlob('image/png')`, one `createObjectURL`, one anchor click with `download="jack.png"`, one `revokeObjectURL`, and the failure message cleared
    - Failure: `null` blob, a throwing `toBlob`, and a missing `toBlob` each show `"Could not save the pumpkin"`, create no URL, and trigger no download
    - `CarveState` snapshot is identical before and after in every case
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

  - [x] 4.4 Write overlay and light wiring tests in `apps/jack/app.test.ts`
    - Zero-size canvas hides all overlay and row highlights and keeps `__knock.active` unchanged; a non-zero size realigns them
    - `light` toggles `snapshot().lit` and redraws the canvas
    - No timer or `requestAnimationFrame` is scheduled by the app after mount
    - _Requirements: 3.5, 3.7, 8.1, 8.5, 11.2_

  - [x] 4.5 Write a stylesheet check in `apps/jack/style.test.ts`
    - Read `index.html` and assert the declared values: font size at least 32 px for tool labels and status, outline at least 6 px on `data-scan-active`, a near-black page background, and no text containing "ouija", "spirit board", "planchette", or "talking board"
    - Confirm `kit/lint.test.ts` scans `apps/` recursively so the new files are covered, and add no duplicate lint test
    - _Requirements: 2.2, 12.2, 12.3, 12.4, 12.7_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Final verification and commit
  - Run `npm test` from the repository root and fix any failure until it exits with code 0, including the existing kit and Rapping_Table tests and the new Jack tests
  - Run `npm run build` from the repository root and fix any failure until it exits with code 0
  - Run `git add -A`
  - Run `git commit -m "feat: JACK one-switch pumpkin carver"`
  - Run each command directly in PowerShell and pipe output; do not assign output to variables, write temp or log files, or use Remove-Item, Set-Content, or Out-File; use `npx --no-install` for any npx call
  - _Requirements: 2.2, 2.4, 11.4_

## Notes

- Every task is required, including all test tasks. No task is marked optional.
- Each correctness property from the design has its own test (Properties 1 to 13).
- Task 6 must run last, after all earlier tasks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "2.3", "3.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.2", "2.4", "4.5"] },
    { "id": 2, "tasks": ["1.4", "3.2"] },
    { "id": 3, "tasks": ["1.5", "3.3", "4.1"] },
    { "id": 4, "tasks": ["1.6", "4.2"] },
    { "id": 5, "tasks": ["1.7", "4.3"] },
    { "id": 6, "tasks": ["1.8", "4.4"] }
  ]
}
```
