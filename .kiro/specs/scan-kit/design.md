# Design Document

## Overview

`scan-kit` is the single-switch input layer shared by every app in this repository. It is split into five independently testable pieces:

- **`kit/scan-engine.ts`** — a pure reducer with the fixed API from the requirements. It owns no DOM, no timers, and no globals; it is a function of `(nodes, cfg, state, event) -> { state, selected }`. All scanning, dwell, refractory, and row-entry logic lives here.
- **`kit/switch.ts`** — the only place a real keyboard event is read. It turns a window `keydown` of Space or Enter (with `repeat` false) into exactly one `Press` callback invocation, and calls `preventDefault` whenever the key is Space or Enter regardless of `repeat`.
- **`kit/registry.ts`** — `mountScanner` binds the engine to the real DOM: it renders `data-scan-action` / `data-scan-group` / `data-scan-active`, runs a 50 ms tick interval, wires `switch.ts` presses into `reduce`, and publishes `window.__knock`.
- **`kit/lint.test.ts`** — a static-analysis test (not a DOM test) that scans `apps/**/*.ts` source text for pointer/mouse/touch/drag event wiring and the `draggable` attribute, per the steering rule that apps need no input beyond the switch.
- **`.kiro/hooks/kit-tests-on-save.json`** — a `PostFileSave` hook (agent-prompt action, no shell command) that re-runs the suite whenever a file under `kit/` or `apps/` is saved.

The engine is the part with real logic and the only part property-based testing applies to in a deep way; `switch.ts` gets a lighter but still universally-quantified treatment over fake keyboard events; `registry.ts` is tested with a hand-written fake DOM (no `jsdom`/`happy-dom`), driven by Vitest fake timers, mostly through example-based and a few property-based assertions over `setRows`/`destroy` sequencing; `lint.test.ts` and the save hook are example/integration style by nature (Requirements 14 and 15 describe fixed behaviors over fixed inputs, not a parameterized domain) and are not property-tested.

## Architecture

```mermaid
flowchart LR
    subgraph Pure
        E[scan-engine.ts<br/>reduce / initScan / activeId]
    end
    subgraph Browser-adjacent
        S[switch.ts<br/>bindSwitch]
    end
    subgraph DOM-binding
        R[registry.ts<br/>mountScanner / setRows / destroy]
    end
    W[window.__knock]
    D[(data-scan-* attributes<br/>+ document.body.dataset.scanStep)]

    S -- Press event --> R
    R -- ScanEvent --> E
    E -- state, selected --> R
    R -- renders --> D
    R -- publishes --> W
    R -- 50ms tick --> E
```

`switch.ts` has no knowledge of the engine or the registry; it only emits presses. `registry.ts` is the single caller of both `switch.ts` and `scan-engine.ts`, and the only module that touches the DOM, `window`, or timers. This keeps the reducer trivially testable without a DOM and the DOM glue trivially testable without timing races, because `registry.ts` is the only place real time and real events mix.

### Scan order and row-column semantics

`activeId` and `reduce` need one shared notion of "scan order":

- **Linear mode**: scan order is `nodes` in array order (rows and non-row nodes alike are treated as a flat list of leaves — a feature using linear mode is expected to pass leaf nodes only).
- **Row-column mode**: at depth 0, scan order is the top-level rows (`nodes` in array order). Once a row is entered (`path = [rowIndex]`), scan order becomes that row's `children` in array order, and `path` becomes `[rowIndex, itemIndex]`.

`ScanState.path` therefore has length 0 or 1 before any node is highlighted/entered in row-column mode is ambiguous only at `initScan`; by convention `initScan` returns `path: [0]` (highlighting the first top-level node) so `activeId` is always defined whenever `nodes` is non-empty. When `nodes` is empty, `activeId` returns `''` and no field of `state` changes on any event (Requirement 8.4).

## Components and Interfaces

### `kit/scan-engine.ts`

```ts
export type ScanNode = { id: string; children?: ScanNode[] };
export type ScanMode = 'linear' | 'row-column';
export type ScanConfig = { mode: ScanMode; dwellMs: number; refractoryMs: number };
export type ScanState = { path: number[]; lastStepAt: number; lastPressAt: number; step: number };
export type ScanEvent = { type: 'tick' | 'press'; now: number };

export function initScan(now: number): ScanState;
export function reduce(
  nodes: ScanNode[],
  cfg: ScanConfig,
  s: ScanState,
  e: ScanEvent
): { state: ScanState; selected: string | null };
export function activeId(nodes: ScanNode[], s: ScanState): string;
```

Internal helpers (not exported, used to keep `reduce` small and keep the row-cycle-tracking logic testable in isolation inside the same file):

- `scanOrderAt(nodes, path)` — returns the sibling array `path` currently indexes into (top-level `nodes` for `path.length <= 1` in row-column mode before entry, or `nodes[path[0]].children` once a row is entered).
- `nextPath(nodes, cfg, path)` — advances `path` by one step within the current scan order, wrapping to index 0 on overflow. In row-column mode, wrapping at the item level inside an entered row is what triggers the "full cycle without a press" return to row scanning (Requirement 7): `nextPath` detects the wrap and returns a `path` of length 1 (back to the row) instead of wrapping the item index back to 0.
- `acceptPress(cfg, s, now)` — the single `now - lastPressAt >= refractoryMs` check shared by every press-handling branch (Requirements 3.1–3.4), so the refractory rule has exactly one implementation.

`initScan(now)` returns `{ path: nodes.length ? [0] : [0], lastStepAt: now, lastPressAt: -Infinity, step: 0 }`. `lastPressAt = -Infinity` guarantees the first press is always accepted (Requirement 3.3) without a special case, because `now - (-Infinity) >= refractoryMs` is true for any finite `now` and any `refractoryMs`.

`reduce` dispatches on `e.type`:

- **`tick`**: if `e.now - s.lastStepAt < cfg.dwellMs`, return `{ state: s, selected: null }` unchanged (Requirement 2.1). Otherwise compute `nextPath`, set `lastStepAt: e.now`, bump `step` by 1 only if the new `activeId` differs from the old one (it always will for a real advance, but this keeps the Requirement 8 invariant centralized in one place rather than duplicated per branch), and return `selected: null` (Requirement 2.2, 1.7, 5.2, 7.1–7.3).
- **`press`**: if not accepted per `acceptPress`, return `{ state: s, selected: null }` unchanged (Requirement 3.1, 1.6, 4.4, 6.3, 7.4 — one code path for all of these). If accepted:
  - Linear mode: return the current `activeId` as `selected`, and reset `path` to `[0]` with `lastStepAt: e.now`, `step` incremented by 1 (Requirement 1.1, 1.3, 4.3).
  - Row-column mode, `path.length === 1` (a row is highlighted): enter the row, set `path: [path[0], 0]`, `lastStepAt: e.now`, `step += 1`, `selected: null` (Requirement 1.2, 1.4).
  - Row-column mode, `path.length === 2` (an item is highlighted): return that item's `activeId` as `selected`, reset `path: [0]`, `lastStepAt: e.now`, `step += 1` (Requirement 1.2, 1.5, 4.2).
  - Every accepted-press branch sets `lastPressAt: e.now` (Requirement 3.2).

### `kit/switch.ts`

```ts
export type Press = { now: number };
export function bindSwitch(target: { addEventListener: Function; removeEventListener: Function }, onPress: (p: Press) => void): () => void;
```

`bindSwitch` registers exactly one `keydown` listener on `target` (normally `window`) and returns a `stop` function that removes it. The listener:

1. If `e.key` is not `' '`/`'Space'`/`'Enter'`, do nothing (no `preventDefault`, no press) — Requirement 9.2.
2. Otherwise call `e.preventDefault()` always (Requirement 9.1, 9.3).
3. If `e.repeat` is `true`, stop here (Requirement 6.2, 9.3). If `false`, call `onPress({ now: <clock> })` exactly once (Requirement 6.1, 6.4, 6.5, 9.1).

`bindSwitch` never registers a listener for any other event type, satisfying Requirement 9.5 and the steering rule by construction (there is nothing else to disable). `registry.ts` is the only caller and supplies the real `now` via `Date.now()` (or the injected clock used in tests).

### `kit/registry.ts`

```ts
export type ScanAction = { id: string; label: string; element: HTMLElement; run: () => void };
export type ScanRow = { id: string; element: HTMLElement; items: ScanAction[] };
export type MountOptions = {
  mode: ScanMode;
  rows: ScanRow[];
  snapshot?: () => unknown;
  screen?: string;
  clock?: () => number;        // defaults to Date.now
  setIntervalFn?: typeof setInterval;   // test seam, defaults to global setInterval
  clearIntervalFn?: typeof clearInterval;
  windowTarget?: Window;       // defaults to global window
};

export function mountScanner(opts: MountOptions): {
  setRows(rows: ScanRow[]): void;
  destroy(): void;
};
```

`mountScanner`:

1. If a scanner is already mounted, calls `destroy()` on it first (Requirement 10.10) — tracked via a module-level "current instance" handle.
2. Parses `?dwell` / `?refractory` from `location.search` using a strict `^\d+$` check; falls back to `1000` / `300` independently per field on anything else (Requirement 10.6, 10.7).
3. Builds the `ScanNode[]` tree from `rows` (row-column) or the flattened item list (linear), and calls `initScan(clock())`.
4. Renders attributes: every item element gets `data-scan-action="<id>"`; every row container gets `data-scan-group="<id>"`; exactly one element (the one matching `activeId`) gets `data-scan-active="true"` (Requirement 10.1, 10.2, 11.1).
5. Starts a 50 ms interval (via `setIntervalFn`) that calls `reduce(nodes, cfg, state, { type: 'tick', now: clock() })`, applies the result, and re-renders (Requirement 10.5).
6. Calls `bindSwitch(windowTarget, press => { ... })`; the press handler calls `reduce` with `{ type: 'press', now: clock() }`, applies the result, re-renders, triggers a Rap_Pulse when the press was accepted (state changed or a selection occurred), and calls `actions.get(selected).run()` exactly once when `selected` is non-null (Requirement 11.3, 11.4, 11.5, 11.6).
7. Publishes `window.__knock` (Requirement 12.1–12.7).

**Render step** (shared by mount, tick, press, and `setRows`) is one function `render(prevActiveEl, nextActiveEl, nextStep)`:
- Removes `data-scan-active` from the previously active element (if any) and sets it on the new one.
- Writes `document.body.dataset.scanStep = String(nextStep)` only when `nextStep` differs from the last written value (Requirement 11.2) — this is what keeps "Press ignored by refractory ⇒ `scanStep` unchanged" true for free, since `reduce` already left `step` unchanged.

**`setRows(rows)`** replaces the row/action registry synchronously: removes `data-scan-*` from every element no longer present, sets it on every new element, recomputes `nodes`, re-runs `initScan`, and re-renders so exactly one element is active in a Reachable_Scan_State before `setRows` returns (Requirement 10.3). If `rows` is `[]` or every row has zero items, no element is marked active, the interval keeps running, and the call does not throw (Requirement 10.8).

**`destroy()`** clears the interval, calls the `stop` function from `bindSwitch`, deletes `window.__knock`, strips every `data-scan-*` attribute this instance set, and clears the module-level "current instance" handle. Calling `destroy()` again (or calling it when nothing is mounted) is a no-op (Requirement 10.4, 10.9).

**`window.__knock`**:
```ts
window.__knock = {
  get screen() { return opts.screen; },
  get active() { return <id of element with data-scan-active="true", or null>; },
  get step() { return Number(document.body.dataset.scanStep ?? '0') || 0; },
  actions() { return [...actionsById].map(([id, a]) => ({ id, label: a.label })); },
  run(id) {
    const a = actionsById.get(id);
    if (!a) throw new Error(`unknown action id: ${id}`);
    a.run();
  },
  snapshot() { return opts.snapshot ? opts.snapshot() : undefined; },
};
```
`active`/`step` are computed from the DOM/`dataset` on read (not cached) so they can never drift from what is rendered, which is exactly what Requirement 12.2/12.3 require.

### `kit/lint.test.ts`

A Vitest test, no DOM involved. It walks `apps/` recursively (`fs.readdirSync` with `{ recursive: true }` or a manual stack) collecting every `*.ts` file, reads each as text, and runs three regex passes per file, collecting `{file, line}` for every match instead of stopping at the first:

- `addEventListener\(\s*(['"`])(pointer|mouse|touch|drag)\w*\1` or the literal `(['"`])drop\1`, case-insensitive on the event name.
- the literal substring `draggable` (case-sensitive).
- `\.on(pointer|mouse|drag)\w*\s*=` (property-assignment handlers).

If `apps/` does not exist, or a file cannot be read, the test fails naming the path (Requirement 14.7). If any matches are collected, the test fails with one message line per match, each naming the file and the 1-based line number (Requirement 14.2–14.4, 14.6). With no matches the test passes (Requirement 14.5). This test is static text analysis, not a transformation with a meaningful input domain under our control — the "input" is the fixed `apps/` tree — so it is implemented as a single example/integration-style test, not PBT.

### `.kiro/hooks/kit-tests-on-save.json`

```json
{
  "version": "v1",
  "hooks": [
    {
      "name": "kit tests on save",
      "trigger": "PostFileSave",
      "description": "Run the scan-kit test suite whenever kit or app source changes",
      "matcher": "(^|.*[\\/])(kit|apps)[\\/](.*[\\/])?[^\\/]+\\.tsx?$",
      "action": {
        "type": "agent",
        "prompt": "Run npx vitest --run. If any test fails, state the failing test or property name and its counterexample, then fix the code so all tests pass and run them again."
      }
    }
  ]
}
```
This file is created last, only after `npx vitest --run` exits 0 (Requirement 15.6), and is not itself property-tested — it is a single fixed JSON artifact checked by shape/content assertions (Requirement 15.1–15.4), which is an example/schema-validation concern, not a PBT concern.

## Data Models

```mermaid
classDiagram
    class ScanNode {
      +string id
      +ScanNode[] children
    }
    class ScanConfig {
      +ScanMode mode
      +number dwellMs
      +number refractoryMs
    }
    class ScanState {
      +number[] path
      +number lastStepAt
      +number lastPressAt
      +number step
    }
    class ScanEvent {
      +string type
      +number now
    }
    class ScanAction {
      +string id
      +string label
      +HTMLElement element
      +function run
    }
    class ScanRow {
      +string id
      +HTMLElement element
      +ScanAction[] items
    }
    ScanNode "0..1" --> "0..*" ScanNode : children
    ScanRow "1" --> "0..*" ScanAction : items
```

`ScanState.path` is the only piece of state that encodes position: `[]`/`[0]` style top-level index for linear mode and row-not-yet-entered row-column mode, `[rowIdx]` for a highlighted row, `[rowIdx, itemIdx]` for a highlighted item inside an entered row. This single field is what Requirement 4's "Reachable_Scan_State" invariant is checked against: `path` must always index real nodes in `nodes`.

`ScanRow`/`ScanAction` are the registry's DOM-facing types; they never cross into `scan-engine.ts`, which only ever sees the derived `ScanNode[]` tree (`id` plus optional `children`), keeping the reducer DOM-free by construction.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Properties 1–20 cover `scan-engine.ts` (pure, the primary PBT target). Properties 21–24 cover `switch.ts` against a fake event object (pure given injected events). Registry-level behavior (Requirements 10–13) is covered by unit/integration tests against the fake DOM as described in Testing Strategy, since it is DOM-sequencing behavior rather than a pure function with a clean input/output domain; `setRows`'s "exactly one active element" invariant (Requirement 10.3) is still stated as Property 25 because it is a universal structural invariant worth generating many row/item shapes against.

### Property 1: One accepted press selects in linear mode

For all non-empty flat node lists, any dwell/refractory configuration, and any reachable linear-mode state, applying one `press` event at or after the refractory boundary returns `selected` equal to the id of the node `activeId` identified before the press.

**Validates: Requirements 1.1, 1.3**

### Property 2: Two accepted presses select in row-column mode

For all row-column node trees with at least one row containing at least one item, starting from the first row highlighted, applying two `press` events each separated by at least `refractoryMs` returns `selected: null` after the first press and the id of the entered row's first-highlighted item after the second.

**Validates: Requirements 1.2**

### Property 3: Accepted press on a row enters it

For all row-column node trees and any reachable state where a row (not yet entered) is highlighted, an accepted `press` event sets the new highlight to that row's first item, returns `selected: null`, and increments `step` by exactly one.

**Validates: Requirements 1.4**

### Property 4: Accepted press on an item selects it

For all row-column node trees and any reachable state where an item inside an entered row is highlighted, an accepted `press` event returns `selected` equal to that item's id.

**Validates: Requirements 1.5**

### Property 5: Refractory press is a no-op

For all node lists, configurations, and reachable states, a `press` event whose `now` is less than `refractoryMs` after `lastPressAt` leaves every field of `state` unchanged (deep equality) and returns `selected: null`.

**Validates: Requirements 1.6, 3.1, 4.4, 6.3, 7.4**

### Property 6: Dwell suppresses repeated ticks

For all node lists, configurations, and reachable states, any number of `tick` events whose `now` is each less than `dwellMs` after the state's `lastStepAt` leave `path`, `lastStepAt`, and `step` unchanged.

**Validates: Requirements 1.7, 2.1**

### Property 7: Dwell-elapsed tick advances exactly one step

For all node lists, configurations, and reachable states, a `tick` event whose `now` is at least `dwellMs` after `lastStepAt` advances the highlight to the next node in scan order, sets `lastStepAt` to that event's `now`, and increments `step` by exactly one.

**Validates: Requirements 2.2**

### Property 8: Refractory boundary accepts

For all node lists, configurations, and reachable states, a `press` event whose `now` is at least `refractoryMs` after `lastPressAt` is accepted and the resulting state's `lastPressAt` equals that event's `now`.

**Validates: Requirements 3.2, 3.3**

### Property 9: Zero refractory accepts every press

For all node lists and reachable states, when `refractoryMs` is `0`, every `press` event is accepted regardless of elapsed time since `lastPressAt`.

**Validates: Requirements 3.4**

### Property 10: Highlight is always on a real node

For all node lists and any finite sequence of `tick`/`press` events applied in order starting from `initScan`, after every event in the sequence, `activeId(nodes, state)` identifies a node that exists at the position `state.path` describes in `nodes`.

**Validates: Requirements 4.1**

### Property 11: Row-column selection resumes at the first row

For all row-column node trees with at least one row and item, a selecting `press` event (one made from an entered row's item) sets the next highlight to the first top-level row.

**Validates: Requirements 4.2**

### Property 12: Linear selection resumes at the first node

For all non-empty flat node lists, a selecting `press` event sets the next highlight to `nodes[0]`.

**Validates: Requirements 4.3**

### Property 13: Row-entry survives a missed dwell

For all row-column node trees where a row has been entered and an item (not the row's last item) is highlighted, a dwell-elapsed `tick` event (no press) advances to the next item within the same row — `path` stays length 2 with the same row index.

**Validates: Requirements 5.2**

### Property 14: Missed presses return to the same node within one cycle

For all node lists of length N in linear mode (or one row's N items in row-column mode after entry), applying N consecutive dwell-elapsed `tick` events with no intervening press returns the highlight to the exact node it started at.

**Validates: Requirements 5.3**

### Property 15: A full item cycle without a press returns to row scanning

For all row-column node trees with a row of K items entered, applying K consecutive dwell-elapsed `tick` events with no press results in a state highlighting the row itself (`path` length 1, same row index) rather than wrapping back into the items, with `lastStepAt` equal to the `now` of the final tick and `step` one greater than before the first of the K ticks that completed the cycle.

**Validates: Requirements 7.1, 7.2, 7.3**

### Property 16: Step increments if and only if the highlight changes

For all node lists, configurations, and reachable states, applying any single `tick` or `press` event increments `step` by exactly one when the resulting `activeId` differs from the prior `activeId`, and leaves `step` unchanged when it does not.

**Validates: Requirements 8.1, 8.2**

### Property 17: `initScan` starts at step zero

For all finite `now` values, `initScan(now).step` equals `0`.

**Validates: Requirements 8.3**

### Property 18: Empty node list never changes step

For all configurations, reachable states, and `tick`/`press` events, when `nodes` is `[]`, `reduce([], cfg, state, event).state.step` equals `state.step`.

**Validates: Requirements 8.4**

### Property 19: Non-switch keys never produce a press

For all synthetic keydown-like events whose `key` is not `' '`, `'Space'`, or `'Enter'`, `bindSwitch` invokes neither `preventDefault` nor the press callback.

**Validates: Requirements 9.2**

### Property 20: Held switch key emits exactly one press

For all sequences of keydown events for the same switch key (Space or Enter) where the first has `repeat: false` and every subsequent event has `repeat: true`, `bindSwitch` calls `preventDefault` on every event in the sequence and invokes the press callback exactly once for the whole sequence.

**Validates: Requirements 6.1, 6.2, 6.4, 9.1, 9.3**

### Property 21: Released-and-pressed-again emits one press per press

For all sequences of independent keydown events for a switch key, each with `repeat: false`, `bindSwitch` invokes the press callback exactly once per event in the sequence.

**Validates: Requirements 6.5**

### Property 22: Stopped switch emits nothing

For all sequences of switch-key keydown events with `repeat: false`, if `stop()` (the function `bindSwitch` returns) is called before the sequence is dispatched, none of the events invoke `preventDefault` or the press callback.

**Validates: Requirements 9.4**

### Property 23: `setRows` always leaves exactly one active element, or none for an empty registry

For all generated row/item shapes (including rows with zero items and an empty row list) passed to `setRows` on a mounted scanner, after the synchronous call returns, the fake DOM has exactly one element with `data-scan-active="true"` when at least one item exists across all rows, and zero such elements when the total item count is zero; in both cases the call does not throw.

**Validates: Requirements 10.3, 10.8**

## Error Handling

- **Malformed URL parameters** (`?dwell`/`?refractory` not matching `^\d+$`, including negative numbers, decimals, or non-numeric text): `mountScanner` falls back to that parameter's default independently; it never throws (Requirement 10.7).
- **Unknown action id passed to `window.__knock.run(id)`**: throws `new Error` whose message contains the id; no `run()` is called (Requirement 12.5). This is the one place the public API is expected to throw, and it is covered by a unit test, not a property, because "contains the id" is a simple string-containment check better pinned down with concrete examples (including an id containing special characters) than generated broadly.
- **`setRows` with zero rows or all-empty rows**: no element is marked active, the tick interval is left running, and the call does not throw (Requirement 10.8, Property 23).
- **Double `destroy()`**: the second call is a no-op; it must not throw even though the interval/listener/attributes were already cleared (Requirement 10.9). Implemented by guarding the whole body of `destroy()` on the module-level "currently mounted" flag.
- **Re-`mountScanner` while already mounted**: the implementation calls `destroy()` on the previous instance before building the new one, so no two intervals or listeners ever coexist (Requirement 10.10).
- **Unreadable or missing `apps/` directory in `lint.test.ts`**: the test fails and names the path rather than silently passing (Requirement 14.7) — implemented by not swallowing the `fs` error, letting it surface through the test's own assertion with the path attached.
- **Malformed save hook JSON**: not an engine runtime concern; it is caught by the hook's own shape being asserted directly (constant JSON written once) rather than generated, so there is no dynamic error path to handle at runtime.

## Testing Strategy

**Libraries**: Vitest (`describe`/`it`/`expect`) for structure and assertions, `fast-check` for property-based testing. Every `fast-check` property test uses `fc.assert(fc.property(...), { numRuns: 100 })` at minimum. Each property test is tagged in a comment immediately above it:

```ts
// Feature: scan-kit, Property 7: Dwell-elapsed tick advances exactly one step
```

and the test body or its `it(...)` title also states `Validates: Requirements 2.2` so failures are traceable back to this document.

**Unit tests** (concrete examples, edge cases, and the error paths from Error Handling) are kept deliberately small since the properties above already cover the input space broadly:

- `scan-engine.ts`: `initScan(0)` shape check; a two-row/three-item linear-vs-row-column fixture walked through by hand once as a smoke example per mode; the `nodes = []` call for every event type (also covered by Property 18, kept as one concrete example for readability).
- `switch.ts`: one example wiring a real `KeyboardEvent`-shaped object (`{ key: 'Enter', repeat: false, preventDefault: vi.fn() }`) through `bindSwitch` and asserting the spy call, as a smoke test complementing Properties 19–22.
- `registry.ts`: mount → one tick → one press → `destroy` walked through once against the fake DOM (asserting `data-scan-action`/`data-scan-group`/`data-scan-active` placement, Rap_Pulse visibility, and that `run()` fires); `window.__knock.run('missing')` throws with the id in the message (Requirement 12.5); `run(id)` on a registered action fires synchronously without a press (Requirement 12.4); `actions()` shape with zero and with several registered actions (Requirement 12.7); `?dwell=abc&refractory=-1` and `?dwell=250&refractory=` fixtures resolving to the right defaults (Requirement 10.6, 10.7); double `destroy()`; `mountScanner` while already mounted destroys the old instance (assert only one interval/listener survives); Requirement 18.1–18.2 asserted by grepping `registry.ts`'s own source for `addEventListener('pointer`/`mouse`/`touch`/`drag`/`drop`/`click'` and for `draggable`, exactly like `lint.test.ts` does for `apps/`.
- `lint.test.ts` itself is example-based: fixtures with a clean file, a file with `addEventListener('pointermove', ...)`, a file with `draggable`, a file with `element.onmousedown = ...`, and a missing-`apps/`-directory case, asserting the reported file and line number for each.
- Save hook: `JSON.parse` the file and assert its exact shape (`version`, one entry in `hooks`, `trigger === 'PostFileSave'`, the matcher string, `action.type === 'agent'`, the exact prompt string) — a schema/example check, not a property.

**Fake DOM for `registry.ts`** (Requirement 13): a small repository-local module (e.g. `kit/test/fake-dom.ts`) providing just enough of `document`/`window`/`HTMLElement`/`dataset` for the registry's needs — `createElement`, `getAttribute`/`setAttribute`/`removeAttribute`, a `dataset` proxy backed by the same attribute map, `querySelectorAll('[data-scan-active="true"]')`-equivalent lookup, an `addEventListener`/`removeEventListener`/`dispatchEvent` pair for `keydown` (carrying `key`/`repeat`/a `preventDefault` spy), and `location.search`. Combined with Vitest's fake timers (`vi.useFakeTimers()` + `vi.advanceTimersByTime(ms)`) for the 50 ms tick interval and dwell/refractory timing, this exercises `registry.ts` end-to-end with zero third-party DOM dependency, satisfying Requirement 13.1–13.4. No `jsdom`/`happy-dom` import appears anywhere in `kit/` or `package.json` (Requirement 13.2).

**Property-based tests for `registry.ts`** are limited to Property 23 (`setRows` structural invariant), generated over row/item-count shapes using the fake DOM; everything else at the registry level is sequencing/wiring behavior best pinned down with the concrete scenarios above; this matches the PBT-applicability guidance (registry is DOM orchestration, not a pure transformation, so most of its coverage is integration-style rather than property-style) while still property-testing the one piece of registry behavior that is a genuine "for all shapes" invariant.

**Generators** (fast-check):

- `scanNode`: recursive arbitrary for `{ id, children? }` using unique string ids (e.g. `fc.uniqueArray` of `fc.stringMatching(/^[a-z][a-z0-9]{0,5}$/)` then shaped into rows/items), bounded depth of 2 to match the engine's row/item model.
- `scanConfig`: `{ mode: fc.constantFrom('linear', 'row-column'), dwellMs: fc.integer({min: 0, max: 5000}), refractoryMs: fc.integer({min: 0, max: 2000}) }`.
- `reachableState`: built by `fc.commands` or a hand-rolled fold — start from `initScan(now0)` and apply a generated sequence of `tick`/`press` events, returning the final state alongside the sequence that produced it, so "reachable" is enforced by construction rather than asserted after the fact.
- `pressEvent`/`tickEvent`: `{ type, now: fc.integer({min: 0, max: 10_000_000}) }`, with `now` chosen either from a window around `lastStepAt`/`lastPressAt` (to deliberately hit near-boundary cases) or uniformly at random, mixed across runs.

All 100+-iteration runs stay fast because the engine and switch functions are pure and the fake DOM has no real I/O; the only timing dependency (the registry's 50 ms interval) runs under fake timers, so the whole suite remains deterministic and fast under `npx vitest --run`.
