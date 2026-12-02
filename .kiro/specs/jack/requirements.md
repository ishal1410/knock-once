# Requirements Document

## Introduction

JACK (`apps/jack/`) is a one-switch pumpkin carver for people who can press only one switch. It is governed by `.kiro/steering/switch-access.md` and built only on the scan-kit (`mountScanner`, `ScanAction`, `ScanRow` from `kit/registry.ts`). A press of Space or Enter is the only input. The app scans in `row-column` mode: the first press selects a row, the second selects an item in that row.

A pumpkin face is drawn on a `<canvas>` divided into a square grid of carvable cells. The grid size is a constant, `GRID_SIZE = 10`, so the grid has 10 x 10 cells. The user carves or uncarves single cells, stamps ready-made stencils (eyes, mouth), toggles a candle glow, undoes the last carve change, and saves the pumpkin as `jack.png`. The game is turn-based: there are no timers in game logic and no lose state.

All app state (carved cells, lit, mode, undo history) lives outside the canvas. The canvas only renders that state (state -> render).

Rows, in scan order:

| Row id | Items (action id: label) |
| --- | --- |
| `tools` | `stencil-eyes`: "Eyes"; `stencil-mouth`: "Mouth"; `mode-toggle`: "Mode: Carve" or "Mode: Uncarve"; `undo`: "Undo"; `light`: "Light"; `save`: "Save"; `go-home`: "Home" (returns to the Home page, keeping `location.search`) |
| `grid-0` â€¦ `grid-9` | `cell-<r>-0` â€¦ `cell-<r>-9`, where `<r>` is the row number of the grid Row |

Stencil cell sets, written as (row, column):

| Stencil | Cells |
| --- | --- |
| Eyes | (2,2), (3,1), (3,2), (3,3), (2,7), (3,6), (3,7), (3,8) — two eyes with a 2-column gap (amended: the old cells touched at (3,4)/(3,5) and read as one bar) |
| Mouth | (5,2), (5,7), (6,2), (6,3), (6,4), (6,5), (6,6), (6,7), (7,3), (7,4), (7,5), (7,6) |

Visual direction: a Halloween scene with high contrast, readable at video size. A large glowing orange pumpkin sits on a dark background. A bright candle-glow highlight marks the scanned Row or Cell. Tool labels are large. The scene contains no Ouija imagery.

## Glossary

- **Jack**: The app in `apps/jack/` (HTML page plus TypeScript).
- **Scan_Registry**: The kit module `kit/registry.ts` that exports `mountScanner`, `ScanAction`, and `ScanRow`.
- **Knock_API**: The object `window.__knock = { screen, active, step, actions(), run(id), snapshot() }` exposed by the Scan_Registry.
- **Scan_Lint**: The scan-kit test (`kit/lint.test.ts`) that reports pointer, mouse, touch, and drag handlers and `draggable` attributes in app source files.
- **Item**: A selectable element registered with the Scan_Registry as a `ScanAction`.
- **Row**: A group of Items registered with the Scan_Registry as a `ScanRow`.
- **Press**: One activation of the single switch (keydown of Space or Enter, ignoring repeats), handled by the kit.
- **GRID_SIZE**: The constant 10, the number of cell rows and the number of cell columns of the Pumpkin_Canvas.
- **Pumpkin_Canvas**: The `<canvas>` element on which the pumpkin face is drawn.
- **Cell**: One carvable square of the Pumpkin_Canvas, identified by a row `r` and column `c`, each from 0 to GRID_SIZE - 1.
- **Cell_Key**: The string `"<r>-<c>"` that identifies a Cell, for example `"3-4"`.
- **Carved_Set**: The set of Cell_Keys of Cells that are carved. Its initial value is the empty set.
- **Mode**: The current carving mode, either `carve` or `uncarve`. Its initial value is `carve`.
- **Lit**: The boolean that says whether the candle glow is rendered. Its initial value is `false`.
- **History**: The list of earlier Carved_Set values, newest last, from which Undo restores. Its initial value is the empty list.
- **Carve_State**: The tuple of Carved_Set, Mode, Lit, and History.
- **Tool_Item**: An Item in the `tools` Row.
- **Tools_Row**: The Row with id `tools`.
- **Grid_Row**: A Row with id `grid-0` to `grid-9`.
- **Cell_Item**: An Item with id `cell-<r>-<c>`, the Item that selects the Cell (r, c).
- **Cell_Overlay**: The transparent element of a Cell_Item, positioned over the matching Cell of the Pumpkin_Canvas.
- **Stencil**: A fixed set of Cells defined in the Introduction, either Eyes or Mouth.
- **Carve_Action**: Applying the current Mode to one Cell: add the Cell to the Carved_Set in `carve` mode, remove it in `uncarve` mode.
- **Undo_Action**: Restoring the Carved_Set to the most recent History entry and removing that entry.
- **Save_Action**: Downloading the Pumpkin_Canvas image as `jack.png`.
- **App_State**: The JSON object `{ carved: string[], lit: boolean, mode: 'carve' | 'uncarve' }` returned by `snapshot()`.

## Requirements

### Requirement 1: Scan Structure

**User Story:** As a switch user, I want the screen organised into rows I can scan, so that I can reach any tool or any pumpkin cell with two presses.

#### Acceptance Criteria

1. WHEN the Jack starts, THE Jack SHALL mount the Scan_Registry with `mode: 'row-column'`.
2. WHEN the Jack starts, THE Jack SHALL register exactly 11 Rows in this order: `tools`, then `grid-0` to `grid-9`.
3. WHEN the Jack starts, THE Jack SHALL register in the Tools_Row exactly 7 Items, `stencil-eyes`, `stencil-mouth`, `mode-toggle`, `undo`, `light`, `save`, and `go-home`, in that order. _(Amended in docs/DESIGN.md step 5: `go-home` added.)_
4. WHEN the Jack starts, THE Jack SHALL register in each Grid_Row `grid-<r>` exactly 10 Items, `cell-<r>-0` to `cell-<r>-9`, in column order.
5. WHEN the Jack starts, THE Jack SHALL register exactly GRID_SIZE x GRID_SIZE Cell_Items, so that the Knock_API `actions()` list contains 7 + 100 = 107 Items with unique ids and no Item outside the Tools_Row or a Grid_Row. _(Amended in docs/DESIGN.md step 5: was 6 + 100 = 106.)_
6. THE Jack SHALL derive the number of Grid_Rows, the number of Cell_Items per Grid_Row, and the Pumpkin_Canvas cell geometry from GRID_SIZE, so that changing GRID_SIZE to N yields N Grid_Rows, N Cell_Items per Grid_Row, and 7 + N x N Items with no other code change.
7. THE Jack SHALL give each registered Item a non-empty `label` of 1 to 40 characters that equals its visible text, and each Cell_Item a label of the form "Row <r+1> column <c+1>" (`cell-0-0` has "Row 1 column 1", `cell-9-9` has "Row 10 column 10").

### Requirement 2: Switch-Only Access

**User Story:** As a switch user, I want every function to work from the single switch alone, so that no other device is needed.

#### Acceptance Criteria

1. THE Jack SHALL make every Tool_Item and every Cell_Item selectable through Presses alone, where a Press is a keydown of Space or Enter with `e.repeat` false, and no mouse, touch, hover, drag, arrow key, or other key is needed.
2. THE Jack SHALL contain no `addEventListener` call for pointer, mouse, touch, or drag events, no `on`-handler property assignment for those events, and no `draggable` attribute, and the Scan_Lint test SHALL report zero violations for the Jack source files.
3. THE Jack SHALL register every selectable element with the Scan_Registry so that each selectable element carries a unique `data-scan-action` attribute and no selectable element lacks one.
4. THE Jack SHALL import sibling TypeScript modules with explicit `.ts` extensions, so that the entry module runs under plain node.
5. THE Jack SHALL pass `screen: 'jack'` and a `snapshot` function to `mountScanner`, where `snapshot` returns JSON-serialisable state read from outside the Pumpkin_Canvas.
6. WHERE the `?dwell` or `?refractory` URL parameter is absent, THE Jack SHALL leave both values to the Scan_Registry, with defaults of 1000 ms and 300 ms.
7. WHEN a Press selects an Item, THE Jack SHALL complete the Item effect and update the rendered state with no further Press.
8. IF no Press occurs within the dwell time of an Item, THEN THE Jack SHALL leave the Carve_State unchanged and keep scanning, so that a missed Press costs one scan cycle and no progress.
9. THE Jack SHALL need no Press shorter than the dwell time to reach any Item, so that every Item is reachable by one Press during a highlight of at least the dwell time.

### Requirement 3: Cell Overlays on the Canvas

**User Story:** As a switch user, I want the scan highlight to appear on the pumpkin itself, so that I can see which part of the face I am about to carve.

#### Acceptance Criteria

1. THE Jack SHALL render each Cell_Overlay as a transparent element whose left, top, width, and height each differ by at most 1 CSS px from the matching Cell on the Pumpkin_Canvas display.
2. THE Jack SHALL render each Grid_Row element with a bounding box that spans from the left edge of the first Cell to the right edge of the last Cell of its row and from the top to the bottom of that row, within a tolerance of 1 CSS px.
3. WHILE a Grid_Row is the active scan node, THE Jack SHALL show a candle-glow highlight over every Cell of that row and over no Cell of another row.
4. WHILE a Cell_Item is the active scan node, THE Jack SHALL show a candle-glow highlight over the matching Cell and over no other Cell.
5. WHEN the display size of the Pumpkin_Canvas changes, THE Jack SHALL realign every Cell_Overlay and Grid_Row element within 100 ms, within the tolerances of criteria 1 and 2, at widths from 320 to 3840 CSS px.
6. THE Jack SHALL make each Cell_Overlay at least as wide and as tall as its Cell on the Pumpkin_Canvas display, with a minimum of 1 CSS px in each dimension.
7. IF the Pumpkin_Canvas has a display width or height of zero, THEN THE Jack SHALL hide all Cell_Overlay and Grid_Row highlights, keep the scan state unchanged, and realign them when both dimensions are non-zero.

### Requirement 4: Carve and Uncarve Cells

**User Story:** As a switch user, I want to carve or uncarve a single cell, so that I can shape the pumpkin face one cell at a time.

#### Acceptance Criteria

1. WHILE Mode is `carve`, WHEN a Cell_Item is selected and its Cell_Key is not in the Carved_Set, THE Jack SHALL add the Cell_Key to the Carved_Set, increasing its size by 1 and changing nothing else in it.
2. WHILE Mode is `uncarve`, WHEN a Cell_Item is selected and its Cell_Key is in the Carved_Set, THE Jack SHALL remove the Cell_Key from the Carved_Set, decreasing its size by 1.
3. WHEN a Carve_Action changes the Carved_Set, THE Jack SHALL append a copy of the previous Carved_Set to the History, increasing the History length by 1.
4. IF a Carve_Action would leave the Carved_Set unchanged, THEN THE Jack SHALL leave the Carved_Set and the History unchanged and report no error.
5. WHILE Mode is `uncarve`, THE Jack SHALL produce from each Carve_Action a Carved_Set that is a subset of the Carved_Set before it.
6. WHILE Mode is `carve`, THE Jack SHALL produce from each Carve_Action a Carved_Set that is a superset of the Carved_Set before it.
7. WHEN a Carve_Action is applied a second time in a row to the same Cell in the same Mode, THE Jack SHALL leave the Carved_Set and the History identical to their values after the first application.
8. IF a Cell_Key has a row `r` or a column `c` that is not an integer from 0 to GRID_SIZE - 1, THEN THE Jack SHALL reject the Cell_Key, leave the Carved_Set and the History unchanged, and report no error.

### Requirement 5: Stencils

**User Story:** As a switch user, I want ready-made eyes and a grin, so that I can carve a face in a few presses.

#### Acceptance Criteria

1. WHEN `stencil-eyes` is selected, THE Jack SHALL produce a Carved_Set equal to the union of the Carved_Set before the selection and the Cells of the Eyes Stencil.
2. WHEN `stencil-mouth` is selected, THE Jack SHALL produce a Carved_Set equal to the union of the Carved_Set before the selection and the Cells of the Mouth Stencil.
3. WHEN a Stencil is selected, THE Jack SHALL produce a Carved_Set that is a superset of the Carved_Set before the selection, regardless of Mode.
4. WHEN a Stencil is selected, THE Jack SHALL remove no Cell_Key from the Carved_Set.
5. WHEN a Stencil selection changes the Carved_Set, THE Jack SHALL append the previous Carved_Set to the History as exactly one entry, increasing the History length by 1.
6. IF every Cell_Key of a selected Stencil is already in the Carved_Set, THEN THE Jack SHALL leave the Carved_Set and the History unchanged and add no History entry.
7. WHEN a Stencil is selected twice in a row, THE Jack SHALL produce after the second selection a Carved_Set identical to the one after the first selection and a History length equal to the one after the first selection.
8. WHEN a Stencil is selected, THE Jack SHALL leave Mode unchanged.

### Requirement 6: Mode Toggle

**User Story:** As a switch user, I want to switch between carving and uncarving, so that I can fix mistakes with the same two-press selection.

#### Acceptance Criteria

1. WHEN `mode-toggle` is selected while Mode is `carve`, THE Jack SHALL set Mode to `uncarve`.
2. WHEN `mode-toggle` is selected while Mode is `uncarve`, THE Jack SHALL set Mode to `carve`.
3. WHEN Mode changes, THE Jack SHALL display "Mode: Carve" or "Mode: Uncarve" in both the visible text and the `label` of the `mode-toggle` Item before the next highlight change.
4. WHEN `mode-toggle` is selected, THE Jack SHALL leave the Carved_Set and the History unchanged, including the number and order of History entries.
5. WHEN `mode-toggle` is selected twice in a row, THE Jack SHALL restore the Mode that held before the first selection.
6. WHEN the Jack starts, THE Jack SHALL set Mode to `carve` and show "Mode: Carve" in the visible text and the `label` of the `mode-toggle` Item.

### Requirement 7: Undo

**User Story:** As a switch user, I want to undo my last change, so that a mistaken Press does not cost me the pumpkin.

#### Acceptance Criteria

1. WHEN `undo` is selected and the History has at least 1 entry, THE Jack SHALL perform the Undo_Action, removing the most recent History entry and restoring the Carved_Set recorded in it.
2. WHEN the Undo_Action is performed, THE Jack SHALL restore a Carved_Set equal to the Carved_Set held immediately before the most recent changing Carve_Action or Stencil selection.
3. WHEN `undo` is selected, THE Jack SHALL leave Mode and Lit unchanged, whether or not the History is empty.
4. IF `undo` is selected and the History has 0 entries, THEN THE Jack SHALL leave the whole Carve_State unchanged and report no error.
5. WHEN `undo` is selected, THE Jack SHALL decrease the History length by 1 if the History has at least 1 entry, and otherwise leave the History length at 0.
6. WHEN n changing carve operations (n >= 1) from an initial Carved_Set are followed by n `undo` selections, THE Jack SHALL restore the initial Carved_Set and an empty History.
7. WHEN `undo` is selected, THE Jack SHALL add no History entry.

### Requirement 8: Candle Glow

**User Story:** As a switch user, I want to light the pumpkin, so that I can see the carved face glow.

#### Acceptance Criteria

1. WHEN `light` is selected, THE Jack SHALL set Lit to the opposite of its current value and re-render the Pumpkin_Canvas within 100 ms.
2. WHILE Lit is `true`, THE Jack SHALL render the carved Cells in a bright candle-glow colour and a warm glow halo around the pumpkin that extends beyond its outline on the Pumpkin_Canvas.
3. WHILE Lit is `false`, THE Jack SHALL render the carved Cells as dark openings and render no glow halo.
4. WHEN `light` is selected, THE Jack SHALL leave the Carved_Set and the History unchanged, including the number and order of History entries.
5. WHILE Lit is `true`, THE Jack SHALL render the glow as a static image with no timer, no animation frame callback, and no flicker, so that two Pumpkin_Canvas snapshots taken 5 s apart are pixel-identical.
6. WHEN `light` is selected while the Carved_Set is empty, THE Jack SHALL still toggle Lit and render the glow halo when Lit becomes `true`.

### Requirement 9: Save Image

**User Story:** As a switch user, I want to save my pumpkin as a picture, so that I can keep it and share it.

#### Acceptance Criteria

1. WHEN `save` is selected, THE Jack SHALL call `toBlob` exactly once on the Pumpkin_Canvas with the type `image/png`.
2. WHEN `toBlob` delivers a non-null Blob, THE Jack SHALL create exactly one object URL for the Blob, create an anchor element with `download` set to `jack.png` and `href` set to that URL, and trigger the download with one script click on the anchor.
3. WHEN the script click on the anchor has been issued, THE Jack SHALL revoke the object URL exactly once.
4. WHEN `save` is selected, THE Jack SHALL leave the Carved_Set, Mode, Lit, and History unchanged, whether the save succeeds or fails.
5. IF `toBlob` delivers `null`, is unavailable, or throws, THEN THE Jack SHALL show the visible status message "Could not save the pumpkin", create no object URL, trigger no download, and leave the Carve_State unchanged.
6. WHEN a save succeeds, THE Jack SHALL clear any visible "Could not save the pumpkin" message.
7. THE Jack SHALL trigger the download without any pointer, mouse, touch, or drag handler.

### Requirement 10: State and Rendering

**User Story:** As a developer, I want state kept outside the canvas, so that tests and the Knock_API can read it without inspecting pixels.

#### Acceptance Criteria

1. THE Jack SHALL hold the Carve_State in a module outside the Pumpkin_Canvas and outside the DOM.
2. WHEN the Carve_State changes, THE Jack SHALL redraw the Pumpkin_Canvas from the Carve_State alone within 100 ms.
3. THE Jack SHALL read no application state from the Pumpkin_Canvas pixels.
4. WHEN the Knock_API `snapshot()` is called, THE Jack SHALL return an App_State that reflects the current Carve_State and leave the Carve_State unmodified.
5. THE Jack SHALL list the Cell_Keys in `carved` of the App_State without duplicates, sorted by row number ascending and then by column number ascending.
6. THE Jack SHALL return from `snapshot()` a JSON-serialisable object with exactly the keys `carved`, `lit`, and `mode`.
7. WHEN the Knock_API `run(id)` is called with the id of a registered Item, THE Jack SHALL apply the effect of that Item exactly as a Press selection of that Item does, so that `snapshot()` afterwards equals the `snapshot()` after a Press selection from the same starting Carve_State.
8. IF the Knock_API `run(id)` is called with an id that is not registered, THEN THE Scan_Registry SHALL throw an `Error` with the message `unknown action id: <id>` and THE Jack SHALL leave the Carve_State unchanged.
9. FOR ALL valid App_State values, serialising to JSON and parsing the result SHALL produce an equal App_State (round-trip property).
10. WHEN the app starts, THE Jack SHALL return from `snapshot()` the App_State `{ carved: [], lit: false, mode: 'carve' }`.

### Requirement 11: Turn-Based Play

**User Story:** As a switch user, I want the game to wait for me, so that I never lose and never need to hurry.

#### Acceptance Criteria

1. WHEN an Item is selected, THE Jack SHALL apply exactly one change to the Carve_State, as defined for that Item.
2. IF no Item is selected, THEN THE Jack SHALL leave the Carve_State unchanged for any elapsed time, including an idle period of more than 10 minutes.
3. THE Jack SHALL contain no timer, interval, or delay-based call in the carving logic module.
4. THE Jack SHALL define no lose state, no maximum score, and no time limit.
5. WHEN a Press is missed, THE Jack SHALL leave the Carve_State unchanged and advance the scan to the next node after the dwell period (default 1000 ms), requiring no Press faster than the dwell time.
6. WHEN the scan reaches the last node and takes the next step, THE Jack SHALL move the scan to the first node and leave the Carve_State unchanged.

### Requirement 12: Halloween Visual Direction

**User Story:** As a viewer watching a video of the app, I want a bold Halloween look, so that the pumpkin and the scan highlight are readable at video size.

#### Acceptance Criteria

1. THE Jack SHALL render the Pumpkin_Canvas with a dominant orange fill (HSL hue 20 to 35 degrees, saturation of at least 80%, lightness 40% to 60%) on a page background with a relative luminance of at most 0.05.
2. THE Jack SHALL use a text-to-background contrast ratio of at least 7:1 (WCAG 2.x) for every Tool_Item label and every status message.
3. THE Jack SHALL display each Tool_Item label and each status message at a computed font size of at least 32 px.
4. WHILE an element has `data-scan-active="true"`, THE Jack SHALL display on it a candle-glow highlight with a border or outline of at least 6 px, a yellow-orange colour (hue 40 to 55 degrees, lightness of at least 60%), and a contrast ratio of at least 3:1 against the adjacent pumpkin colour and the page background.
5. WHEN the highlight moves, THE Jack SHALL show the highlight on exactly one element, never on two.
6. THE Jack SHALL size the Pumpkin_Canvas to fill the page height beside the Tools_Row (a vertical rail in landscape; a top row in portrait), so that at a 1280 x 720 viewport no scrollbar appears and the Tools_Row and the whole Pumpkin_Canvas are fully visible. _(Amended in docs/DESIGN.md council verdict C5; was "fill the page height below the Tools_Row".)_
7. THE Jack SHALL contain no planchette graphic, no letter-board or alphabet-arc graphic, and no visible text containing "ouija", "spirit board", "planchette", or "talking board".
