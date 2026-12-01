# Implementation Plan: scan-kit

## Overview

Implementation language: TypeScript (the design uses TypeScript signatures). Tests use vitest and fast-check. The order is fixed: scan engine, engine tests, switch, registry with a jsdom-free fake DOM, lint test, full suite run, save hook (last), then one git commit.

## Constraints (apply to every task)

**Switch-access steering (`.kiro/steering/switch-access.md`)**
- The only input is one switch: keydown of Space or Enter is one press (`preventDefault`; ignore `e.repeat`). Mouse, touch, hover, drag, arrows and other keys are never needed.
- The registry sets `data-scan-action="<id>"` on items and `data-scan-group="<id>"` on rows. Kit and app code never call `addEventListener` for pointer, mouse, touch, drag, drop or click events and never set `draggable`.
- Exactly one element has `data-scan-active="true"`. `document.body.dataset.scanStep` increments on every highlight change.
- `?dwell=<ms>` (default 1000) and `?refractory=<ms>` (default 300). `window.__knock = { screen, active, step, actions(), run(id), snapshot() }`.
- `kit/ghost/ghost.js` (if touched) is plain JavaScript with no imports.
- TypeScript files import siblings with explicit `.ts` extensions, for example `import { reduce } from './scan-engine.ts'`.

**Shell rules (Requirement 16)**
- Do not create temporary or log files from the shell. Redirection (`>`, `>>`), `Tee-Object` and `Start-Transcript` count as file creation.
- Do not use `Remove-Item`, `Set-Content`, `Out-File`, or their aliases (`rm`, `del`, `ri`, `sc`).
- Read command output by piping, for example `npm test 2>&1 | Out-String`.
- Write every file with the file-writing tool, never with shell here-strings.
- Run local binaries with `npx --no-install` (for example `npx --no-install vitest --run 2>&1 | Out-String`).
- If a command would break these rules, do not run it.
- When a task ends, confirm that `git status --porcelain 2>&1 | Out-String` shows only intended source changes.

**Test conventions**
- Every property test uses `fc.assert(fc.property(...), { numRuns: 100 })`.
- Directly above each property test, add the comment `// Feature: scan-kit, Property N: <title>` and put `Validates: Requirements X.Y` in a comment or the `it(...)` title.
- Property tests are not postfixed with `*` because the user requires them and the final suite run covers them.

## Tasks

- [x] 1. Implement the scan engine in `kit/scan-engine.ts`
  - [x] 1.1 Create types, `initScan`, `activeId` and internal helpers
    - Export `ScanNode`, `ScanMode`, `ScanConfig`, `ScanState`, `ScanEvent` exactly as in the design.
    - `initScan(now)` returns `{ path: [0], lastStepAt: now, lastPressAt: -Infinity, step: 0 }`.
    - `activeId(nodes, s)` returns `''` for empty `nodes`, otherwise the id at `s.path`.
    - Add non-exported helpers `scanOrderAt`, `nextPath` (wrapping at item level returns to the row, `path` length 1) and `acceptPress` (single `now - lastPressAt >= refractoryMs` check).
    - No DOM, no timers, no globals.
    - _Requirements: 3.3, 4.1, 7.1, 8.3, 8.4_

  - [x] 1.2 Implement `reduce` for `tick` and `press`
    - `tick`: unchanged when `now - lastStepAt < dwellMs`; otherwise advance via `nextPath`, set `lastStepAt`, and bump `step` only if `activeId` changed.
    - `press`: unchanged with `selected: null` when refractory rejects it. When accepted, set `lastPressAt`; linear mode selects the active id and resets to `[0]`; row-column mode enters the row (`[row, 0]`, `selected: null`) or selects the item and resets to `[0]`. Every highlight change sets `lastStepAt: now` and increments `step`.
    - Empty `nodes` leaves every state field unchanged.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 2.1, 2.2, 3.1, 3.2, 3.4, 4.2, 4.3, 4.4, 5.2, 5.3, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.4_

- [x] 2. Write engine tests in `kit/scan-engine.test.ts`
  - [x] 2.1 Create the test file with fast-check generators
    - Import with explicit `.ts` extensions. Add arbitraries `scanNode` / row trees (unique ids, depth 2), `scanConfig` (dwell 0 to 5000, refractory 0 to 2000), `reachableState` (fold of generated events from `initScan`, returning the state and its event sequence), and `pressEvent` / `tickEvent` (`now` 0 to 10_000_000, mixing near-boundary and uniform values).
    - _Requirements: 1.1, 2.1, 3.1_

  - [x] 2.2 Write property test for Property 1
    - **Property 1: One accepted press selects in linear mode**
    - **Validates: Requirements 1.1, 1.3**

  - [x] 2.3 Write property test for Property 2
    - **Property 2: Two accepted presses select in row-column mode**
    - **Validates: Requirements 1.2**

  - [x] 2.4 Write property test for Property 3
    - **Property 3: Accepted press on a row enters it**
    - **Validates: Requirements 1.4**

  - [x] 2.5 Write property test for Property 4
    - **Property 4: Accepted press on an item selects it**
    - **Validates: Requirements 1.5**

  - [x] 2.6 Write property test for Property 5
    - **Property 5: Refractory press is a no-op**
    - **Validates: Requirements 1.6, 3.1, 4.4, 6.3, 7.4**

  - [x] 2.7 Write property test for Property 6
    - **Property 6: Dwell suppresses repeated ticks**
    - **Validates: Requirements 1.7, 2.1**

  - [x] 2.8 Write property test for Property 7
    - **Property 7: Dwell-elapsed tick advances exactly one step**
    - **Validates: Requirements 2.2**

  - [x] 2.9 Write property test for Property 8
    - **Property 8: Refractory boundary accepts**
    - **Validates: Requirements 3.2, 3.3**

  - [x] 2.10 Write property test for Property 9
    - **Property 9: Zero refractory accepts every press**
    - **Validates: Requirements 3.4**

  - [x] 2.11 Write property test for Property 10
    - **Property 10: Highlight is always on a real node**
    - **Validates: Requirements 4.1**

  - [x] 2.12 Write property test for Property 11
    - **Property 11: Row-column selection resumes at the first row**
    - **Validates: Requirements 4.2**

  - [x] 2.13 Write property test for Property 12
    - **Property 12: Linear selection resumes at the first node**
    - **Validates: Requirements 4.3**

  - [x] 2.14 Write property test for Property 13
    - **Property 13: Row-entry survives a missed dwell**
    - **Validates: Requirements 5.2**

  - [x] 2.15 Write property test for Property 14
    - **Property 14: Missed presses return to the same node within one cycle**
    - **Validates: Requirements 5.3**

  - [x] 2.16 Write property test for Property 15
    - **Property 15: A full item cycle without a press returns to row scanning**
    - **Validates: Requirements 7.1, 7.2, 7.3**

  - [x] 2.17 Write property test for Property 16
    - **Property 16: Step increments if and only if the highlight changes**
    - **Validates: Requirements 8.1, 8.2**

  - [x] 2.18 Write property test for Property 17
    - **Property 17: `initScan` starts at step zero**
    - **Validates: Requirements 8.3**

  - [x] 2.19 Write property test for Property 18
    - **Property 18: Empty node list never changes step**
    - **Validates: Requirements 8.4**

  - [x] 2.20 Write engine unit tests
    - `initScan(0)` shape; a two-row, three-item fixture walked once per mode; `nodes = []` for both event types.
    - _Requirements: 1.1, 1.2, 8.3, 8.4_

- [x] 3. Checkpoint - engine
  - Run `npx --no-install vitest --run kit/scan-engine.test.ts 2>&1 | Out-String`. Ensure all tests pass, ask the user if questions arise.

- [x] 4. Implement and test the switch in `kit/switch.ts`
  - [x] 4.1 Implement `bindSwitch`
    - Export `Press` and `bindSwitch(target, onPress)`. Register exactly one `keydown` listener and return a `stop` function that removes it.
    - Keys other than `' '`, `'Space'`, `'Enter'`: no `preventDefault`, no press. Switch keys: always `preventDefault`; emit one press only when `repeat` is false.
    - Register no other event type. Supply `now` from an injectable clock defaulting to `Date.now`.
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 9.1, 9.2, 9.3, 9.4, 9.5_

  - [x] 4.2 Write property test for Property 19 in `kit/switch.test.ts`
    - Create the file with a fake target (`addEventListener`, `removeEventListener`, dispatch helper) and `vi.fn()` spies.
    - **Property 19: Non-switch keys never produce a press**
    - **Validates: Requirements 9.2**

  - [x] 4.3 Write property test for Property 20
    - **Property 20: Held switch key emits exactly one press**
    - **Validates: Requirements 6.1, 6.2, 6.4, 9.1, 9.3**

  - [x] 4.4 Write property test for Property 21
    - **Property 21: Released-and-pressed-again emits one press per press**
    - **Validates: Requirements 6.5**

  - [x] 4.5 Write property test for Property 22
    - **Property 22: Stopped switch emits nothing**
    - **Validates: Requirements 9.4**

  - [x] 4.6 Write switch unit tests
    - One smoke test with `{ key: 'Enter', repeat: false, preventDefault: vi.fn() }`. Assert that `keyup`, `mousedown`, `touchstart` and `pointerdown` produce no press and that only a `keydown` listener is registered.
    - _Requirements: 9.1, 9.5_

- [x] 5. Checkpoint - switch
  - Run `npx --no-install vitest --run 2>&1 | Out-String`. Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement and test the registry with a jsdom-free fake DOM
  - [x] 6.1 Create `kit/test/fake-dom.ts`
    - Hand-written stubs for `document`, `window`, `HTMLElement`, `dataset` (backed by the attribute map), `createElement`, `getAttribute` / `setAttribute` / `removeAttribute`, attribute-based querying, `addEventListener` / `removeEventListener` / `dispatchEvent` for `keydown` (with `key`, `repeat`, `preventDefault` spy), and `location.search`.
    - An unsupported member throws an error naming the missing feature.
    - Do not import or install `jsdom`, `happy-dom` or any DOM package. **If a DOM package turns out to be needed, stop before any install, name the package and the reason, and wait for the user's approval.**
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5_

  - [x] 6.2 Implement `kit/registry.ts`
    - Export `ScanAction`, `ScanRow`, `MountOptions` and `mountScanner(opts)` returning `{ setRows, destroy }`, with the design's test seams (`clock`, `setIntervalFn`, `clearIntervalFn`, `windowTarget`).
    - Destroy any mounted scanner first. Parse `?dwell` / `?refractory` with `^\d+$`, defaulting to 1000 / 300 per field. Run a 50 ms tick interval. Wire `bindSwitch` presses into `reduce`.
    - Render `data-scan-action`, `data-scan-group` and a single `data-scan-active="true"`. Write `document.body.dataset.scanStep` only when the step changes. Show at most one Rap_Pulse per accepted press. Call `run()` exactly once when `selected` is non-null.
    - `setRows` re-registers synchronously and keeps the interval running with zero items. `destroy` is idempotent and clears interval, listener, `window.__knock` and all `data-scan-*` attributes.
    - Publish `window.__knock` with `active` and `step` read from the DOM on access, `run(id)` throwing an Error containing the id for unknown ids, `actions()` and `snapshot()`.
    - Never listen for pointer, mouse, touch, drag, drop or click events and never set `draggable`. Use `.ts` sibling imports.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 18.1, 18.2, 18.4_

  - [x] 6.3 Write property test for Property 23 in `kit/registry.test.ts`
    - Create the file using the fake DOM and `vi.useFakeTimers()`.
    - **Property 23: `setRows` always leaves exactly one active element, or none for an empty registry**
    - **Validates: Requirements 10.3, 10.8**

  - [x] 6.4 Write registry unit tests
    - Mount, one tick, one press, `destroy` walkthrough (attribute placement, Rap_Pulse, `run()` fires once, and a refractory press changes nothing).
    - `window.__knock.run('missing')` throws with the id; `run(id)` fires synchronously without a press; `actions()` with zero and several actions; `active` and `step` match the DOM.
    - `?dwell=abc&refractory=-1` and `?dwell=250&refractory=` resolve to the correct defaults; double `destroy()`; re-mount leaves one interval and one listener.
    - Driving every action with only Space or Enter keydowns works.
    - _Requirements: 10.4, 10.6, 10.7, 10.9, 10.10, 11.3, 11.4, 11.5, 11.6, 12.4, 12.5, 12.7, 18.5_

  - [x] 6.5 Write registry source-scan tests
    - Read `kit/registry.ts` text and assert there is no `addEventListener` for `pointer`, `mouse`, `touch`, `drag`, `drop` or `click`, no `draggable`, and that sibling imports end in `.ts`. Assert that `package.json` and `kit/` contain no `jsdom` or `happy-dom`.
    - _Requirements: 13.2, 18.1, 18.2, 18.4_

- [x] 7. Implement the lint test in `kit/lint.test.ts`
  - [x] 7.1 Write `kit/lint.test.ts`
    - A `lintSource(path, text)` helper returns `{ file, line }` for each match of the three rules in the design: `addEventListener` with a `pointer*` / `mouse*` / `touch*` / `drag*` / `drop` string literal (single, double or backtick quotes, case-insensitive), the text `draggable`, and `.onpointer*` / `.onmouse*` / `.ondrag*` assignments. It reports every match with a 1-based line.
    - The test named "no pointer-only handlers in apps" walks `apps/` recursively over every `.ts` file, and fails naming the path when `apps/` is missing or a file is unreadable.
    - Add fixture tests using in-memory strings: clean file, `pointermove`, `draggable`, `element.onmousedown =`, several matches in one file, and a missing directory.
    - If the real `apps/` files fail the lint, stop and report the findings to the user instead of editing app code.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7_

- [x] 8. Checkpoint - full suite
  - Run `npx --no-install vitest --run 2>&1 | Out-String` and confirm exit code 0 with 0 failures. Run `git status --porcelain 2>&1 | Out-String` and confirm that only intended source changes appear. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Create the save hook (last file created, only after task 8 passes)
  - [x] 9.1 Write `.kiro/hooks/kit-tests-on-save.json` with the file-writing tool
    - Shape: `{"version":"v1","hooks":[{"name","trigger","description","matcher","action":{"type","prompt"}}]}` with exactly one hook and every field a non-empty string.
    - `trigger` is `PostFileSave`. `action.type` is `agent`, with no shell command. `prompt` is exactly: "Run npx vitest --run. If any test fails, state the failing test or property name and its counterexample, then fix the code so all tests pass and run them again."
    - `matcher` must decode from JSON to exactly `(^|.*[\\/])(kit|apps)[\\/](.*[\\/])?[^\\/]+\.tsx?$` (Requirement 15.2), so JSON-escape every backslash. The design's JSON sample escapes differently, so verify the decoded value.
    - Verify with `Get-Content .kiro/hooks/kit-tests-on-save.json -Raw | ConvertFrom-Json | ConvertTo-Json -Depth 5 | Out-String` (output piped, no file written). Check the shape, and check the decoded matcher against `kit/foo.ts`, `apps/jack/main.ts` and `src/a.ts`.
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7_

- [ ] 10. Commit
  - [-] 10.1 Stage and commit once
    - Precondition: task 8 passed and the hook file exists. Otherwise run neither git command and report which condition failed.
    - Record the commit count with `git rev-list --count HEAD 2>&1 | Out-String`.
    - Run `git add -A` from the repository root, then `git commit -m "feat(kit): scan engine, switch, registry from EARS spec; lint test; save hook"` exactly once.
    - On failure, do not retry with `--force`, `--no-verify` or `--amend`. Report the command and its exit code.
    - Confirm `git status --porcelain 2>&1 | Out-String` prints nothing and the commit count rose by exactly one.
    - _Requirements: 16.7, 17.1, 17.2, 17.3, 17.4, 17.5_

## Notes

- Property 1 to 18 live in `kit/scan-engine.test.ts`. Properties 19 to 22 live in `kit/switch.test.ts` and Property 23 in `kit/registry.test.ts`, because they test other modules.
- Requirement 18.3 (`kit/ghost/ghost.js` has no `import` or `export`) has no task because the design defines no ghost file. Add one if that file is wanted.
- Task order matches the requested sequence: engine, engine tests, switch, registry, lint, full suite, hook, commit.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["2.6"] },
    { "id": 8, "tasks": ["2.7"] },
    { "id": 9, "tasks": ["2.8"] },
    { "id": 10, "tasks": ["2.9"] },
    { "id": 11, "tasks": ["2.10"] },
    { "id": 12, "tasks": ["2.11"] },
    { "id": 13, "tasks": ["2.12"] },
    { "id": 14, "tasks": ["2.13"] },
    { "id": 15, "tasks": ["2.14"] },
    { "id": 16, "tasks": ["2.15"] },
    { "id": 17, "tasks": ["2.16"] },
    { "id": 18, "tasks": ["2.17"] },
    { "id": 19, "tasks": ["2.18"] },
    { "id": 20, "tasks": ["2.19"] },
    { "id": 21, "tasks": ["2.20"] },
    { "id": 22, "tasks": ["4.1"] },
    { "id": 23, "tasks": ["4.2"] },
    { "id": 24, "tasks": ["4.3"] },
    { "id": 25, "tasks": ["4.4"] },
    { "id": 26, "tasks": ["4.5"] },
    { "id": 27, "tasks": ["4.6"] },
    { "id": 28, "tasks": ["6.1"] },
    { "id": 29, "tasks": ["6.2"] },
    { "id": 30, "tasks": ["6.3"] },
    { "id": 31, "tasks": ["6.4"] },
    { "id": 32, "tasks": ["6.5"] },
    { "id": 33, "tasks": ["7.1"] },
    { "id": 34, "tasks": ["9.1"] },
    { "id": 35, "tasks": ["10.1"] }
  ]
}
```
