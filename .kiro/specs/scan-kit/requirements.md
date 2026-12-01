# Requirements Document

## Introduction

The scan-kit is the single-switch input layer for the knock-once apps, governed by `.kiro/steering/switch-access.md`. A press of Space or Enter is the only input. The kit automatically moves a highlight across selectable elements, and one press (linear mode) or two presses (row-column mode) selects the highlighted item.

The feature has five parts:

- **A.** `kit/scan-engine.ts`: a pure reducer with no DOM and no timers (Requirements 1 to 8).
- **B.** `kit/switch.ts`: converts window keydown of Space or Enter into one press (Requirement 9).
- **C.** `kit/registry.ts`: `mountScanner` binds the engine to the DOM and exposes `window.__knock` (Requirements 10 to 13).
- **D.** `kit/lint.test.ts`: rejects pointer-only handlers in `apps/` (Requirement 14).
- **E.** `.kiro/hooks/kit-tests-on-save.json`: runs the tests on save (Requirement 15).

Requirements 16 and 17 record the shell rules and the final commit as task constraints.

The engine API is fixed:

```ts
export type ScanNode = { id: string; children?: ScanNode[] };
export type ScanMode = 'linear' | 'row-column';
export type ScanConfig = { mode: ScanMode; dwellMs: number; refractoryMs: number };
export type ScanState = { path: number[]; lastStepAt: number; lastPressAt: number; step: number };
export type ScanEvent = { type: 'tick' | 'press'; now: number };
export function initScan(now: number): ScanState;
export function reduce(nodes: ScanNode[], cfg: ScanConfig, s: ScanState, e: ScanEvent): { state: ScanState; selected: string | null };
export function activeId(nodes: ScanNode[], s: ScanState): string;
```

Linear mode scans a flat list. Row-column mode scans rows. A press on a row enters it, and a press on an item selects it. After a selection, scanning resumes from the first row. One full cycle inside a row without a press returns to row scanning.

## Open Questions

- **Registry tests without jsdom.** Registry tests should use a jsdom-free fake DOM (hand-written stubs for `document`, `window`, `HTMLElement`, `dataset`, `setInterval`). If a DOM environment package is required (for example `jsdom` or `happy-dom`), the implementer MUST stop and ask for approval before installing it.

## Glossary

- **Scan_Engine**: The pure reducer in `kit/scan-engine.ts`. It has no DOM access and no timers.
- **Scan_Switch**: The module `kit/switch.ts` that turns keyboard input into presses.
- **Scan_Registry**: The module `kit/registry.ts` that exports `mountScanner` and `ScanAction`.
- **Scan_Lint**: The test `kit/lint.test.ts`.
- **Save_Hook**: The Kiro hook file `.kiro/hooks/kit-tests-on-save.json`.
- **Press**: One activation of the single switch, produced by a keydown of Space or Enter with `repeat` false.
- **Highlight**: The node identified by `activeId` for a given state.
- **Auto_Scan**: The state in which `tick` events advance the Highlight.
- **Dwell**: The minimum time `dwellMs` the Highlight stays on a node before advancing.
- **Refractory_Window**: The period `refractoryMs` after a Press during which further Presses are ignored.
- **Step**: The `step` counter in `ScanState`. It increases by exactly one each time the Highlight changes.
- **Row**: A top-level `ScanNode` that has children, in `row-column` mode.
- **Item**: A selectable leaf `ScanNode`.
- **Reachable_Scan_State**: A `ScanState` that `initScan` or a finite sequence of `reduce` calls can produce, where `path` indexes an existing node in `nodes`.
- **Rap_Pulse**: A short visible animation on the Highlighted element when a Press is accepted.
- **Knock_API**: The object `window.__knock = { screen, active, step, actions(), run(id), snapshot() }`.
- **Shell_Rules**: The PowerShell constraints in Requirement 16.

## Requirements

### Requirement 1: Select With Minimum Presses

**User Story:** As a switch user, I want to select the highlighted item with the fewest presses the mode allows, so that I can act without needing precise timing.

#### Acceptance Criteria

1. WHILE Auto_Scan is active in linear mode, THE Scan_Engine SHALL select the Highlighted Item using exactly one accepted Press.
2. WHILE Auto_Scan is active in row-column mode, THE Scan_Engine SHALL select the Highlighted Item using exactly two accepted Presses: one on the Highlighted Row, then one on the Highlighted Item inside that Row.
3. WHEN a Press is accepted in linear mode, THE Scan_Engine SHALL return the Highlighted node id as `selected`.
4. WHEN a Press is accepted on a Row in row-column mode, THE Scan_Engine SHALL enter that Row, begin highlighting the first Item in that Row, and return `selected` as null.
5. WHEN a Press is accepted on an Item inside a Row, THE Scan_Engine SHALL return that Item id as `selected`.
6. IF a Press arrives within `refractoryMs` of the previous accepted Press, THEN THE Scan_Engine SHALL ignore it, keep the Highlight unchanged, and return `selected` as null.
7. IF no Press is accepted while a node is highlighted, THEN THE Scan_Engine SHALL advance the Highlight to the next node after `dwellMs` and leave Row-entry progress unchanged.

### Requirement 2: Respect Dwell Time

**User Story:** As a switch user, I want the highlight to stay on each element for the time I configured, so that I have time to react.

#### Acceptance Criteria

1. WHILE fewer than `dwellMs` milliseconds have elapsed since `lastStepAt`, THE Scan_Engine SHALL keep the Highlight and leave `lastStepAt` unchanged, regardless of the number of tick events received.
2. WHEN a tick arrives and at least `dwellMs` milliseconds have elapsed since `lastStepAt`, and the Highlight was not set by an accepted Press whose Refractory_Window is still running (see criterion 3), THE Scan_Engine SHALL advance the Highlight to the next node in scan order, set `lastStepAt` to `now`, and increment `step` by exactly one.
3. WHERE `refractoryMs` is greater than 0 and the Highlight was set by an accepted Press (`lastStepAt` equals `lastPressAt`), THE Scan_Engine SHALL keep that Highlight until more than `refractoryMs` milliseconds have elapsed since `lastStepAt`, even when `dwellMs` is smaller, so that a Press can land on it (Requirement 5.1).

### Requirement 3: Ignore Refractory Presses

**User Story:** As a switch user with tremor, I want accidental double presses ignored, so that one intended press does not select twice.

#### Acceptance Criteria

1. WHEN a Press arrives and `now` minus `lastPressAt` is less than `refractoryMs`, THE Scan_Engine SHALL ignore it, return `selected` as null, and leave every state field unchanged.
2. WHEN a Press arrives and `now` minus `lastPressAt` is at least `refractoryMs`, THE Scan_Engine SHALL accept it and set `lastPressAt` to `now`.
3. WHEN the first Press arrives and no Press was accepted since `initScan`, THE Scan_Engine SHALL accept it and set `lastPressAt` to `now`.
4. WHERE `refractoryMs` is 0, THE Scan_Engine SHALL accept every Press.

### Requirement 4: Resume From Reachable State

**User Story:** As a switch user, I want scanning to carry on after I pick something, so that I never get stuck.

#### Acceptance Criteria

1. WHEN an action completes, THE Scan_Engine SHALL resume scanning from a Reachable_Scan_State.
2. WHEN a selection occurs in row-column mode, THE Scan_Engine SHALL resume scanning from the first Row.
3. WHEN a selection occurs in linear mode, THE Scan_Engine SHALL resume scanning from the first node.
4. WHEN a Press arrives within `refractoryMs` after a selection, THE Scan_Engine SHALL ignore it and leave the Highlight and `step` unchanged.

### Requirement 5: No Input Faster Than Dwell

**User Story:** As a switch user, I want no action to depend on fast reflexes, so that a missed press costs only one scan cycle.

#### Acceptance Criteria

1. WHILE a node is highlighted, THE Scan_Engine SHALL accept every Press that is outside the Refractory_Window and SHALL NOT require input within a window shorter than `dwellMs`.
2. IF no Press is made during a Dwell, THEN THE Scan_Engine SHALL advance the Highlight after `dwellMs` and keep any partial selection, including an entered Row, intact.
3. IF a Press is missed, THEN THE Scan_Engine SHALL highlight the same node again after at most one full scan cycle of ticks.

### Requirement 6: Count Held Key As One Press

**User Story:** As a switch user, I want holding the key down to count as one press, so that I do not trigger repeats.

#### Acceptance Criteria

1. WHEN a keydown event for Space or Enter has `repeat` set to false, THE Scan_Switch SHALL call `preventDefault` and emit exactly one Press.
2. WHEN a keydown event has `repeat` set to true, THE Scan_Switch SHALL emit no Press.
3. IF the Scan_Engine receives a second Press less than `refractoryMs` after the accepted Press, THEN THE Scan_Engine SHALL ignore it, leave the Highlight unchanged, and leave `step` unchanged.
4. WHILE the switch key is held, THE Scan_Switch SHALL emit exactly one Press for the whole hold.
5. WHEN the switch key is released and pressed again with `repeat` set to false, THE Scan_Switch SHALL emit one new Press.

### Requirement 7: Return From Row After A Full Cycle

**User Story:** As a switch user, I want to leave a row I entered by mistake without pressing, so that I can try another row.

#### Acceptance Criteria

1. WHILE the Scan_Engine is scanning inside an entered Row, WHEN the Highlight has moved through every Item once and the dwell of the last Item has elapsed without a Press, THE Scan_Engine SHALL stop item scanning and resume row scanning.
2. WHEN the Scan_Engine returns to row scanning, THE Scan_Engine SHALL Highlight the Row that was entered and increment `step` by one.
3. WHEN the Scan_Engine returns to row scanning, THE Scan_Engine SHALL start the Dwell for that Row at the moment of return.
4. IF a Press arrives within `refractoryMs` after the return, THEN THE Scan_Engine SHALL ignore it and keep the Highlight on the entered Row. To do this, THE Scan_Engine SHALL set `lastPressAt` to the moment of return, so the return opens a Refractory_Window and is held like a Press-set Highlight (Requirement 2.3).

### Requirement 8: Increment Step On Highlight Change

**User Story:** As a test author or observer, I want a step counter that tracks highlight changes, so that I can detect movement reliably.

#### Acceptance Criteria

1. WHEN the Highlighted node changes, THE Scan_Engine SHALL increment `step` by exactly one.
2. WHEN the Highlighted node does not change, THE Scan_Engine SHALL leave `step` unchanged.
3. WHEN `initScan` is called, THE Scan_Engine SHALL return a state with `step` equal to 0.
4. IF `nodes` is empty, THEN THE Scan_Engine SHALL leave `step` unchanged.

### Requirement 9: Convert Switch Keys To Presses

**User Story:** As a switch user, I want Space or Enter to be my one switch, so that any single-key device works.

#### Acceptance Criteria

1. WHEN a window keydown event for Space or Enter arrives with `repeat` false, THE Scan_Switch SHALL call `preventDefault` and emit one Press.
2. WHEN a window keydown event for any other key arrives, THE Scan_Switch SHALL emit no Press and SHALL NOT call `preventDefault`.
3. WHEN a window keydown event for Space or Enter arrives with `repeat` true, THE Scan_Switch SHALL call `preventDefault` and emit no Press.
4. WHEN the Scan_Switch is stopped, THE Scan_Switch SHALL remove its keydown listener, so that a later Space or Enter keydown emits no Press and does not call `preventDefault`.
5. WHEN a Space or Enter keyup, mouse, touch, or pointer event arrives, THE Scan_Switch SHALL emit no Press.

### Requirement 10: Register Elements And Mount Scanner

**User Story:** As an app developer, I want to register elements once and have scanning handled, so that apps need no input code.

#### Acceptance Criteria

1. WHEN `mountScanner` is called, THE Scan_Registry SHALL set `data-scan-action` to the action id on each Item element and SHALL leave the attribute off every unregistered element.
2. WHEN `mountScanner` is called, THE Scan_Registry SHALL set `data-scan-group` to the row id on each Row container, with the row's Item elements inside that container.
3. WHEN `setRows` is called, THE Scan_Registry SHALL replace the registered rows, remove the `data-scan-*` attributes from elements that are no longer registered, set the attributes on the new elements, and keep exactly one element with `data-scan-active="true"` in a Reachable_Scan_State within the same synchronous call.
4. WHEN `destroy` is called, THE Scan_Registry SHALL stop the tick interval, remove the key listener, remove `window.__knock`, and remove every `data-scan-*` attribute it set, so that nothing ticks afterwards.
5. THE Scan_Registry SHALL run the Scan_Engine with a 50 ms tick interval.
6. THE Scan_Registry SHALL read `?dwell` and `?refractory` from the URL and use 1000 ms and 300 ms when the parameters are absent.
7. IF `?dwell` or `?refractory` is not a non-negative integer written with digits only, THEN THE Scan_Registry SHALL use the default for that parameter and keep the value of the other parameter.
8. IF `setRows` is called with zero rows or with rows that contain zero Items, THEN THE Scan_Registry SHALL leave no element active, keep the tick interval running, and not throw.
9. WHEN `destroy` is called on an already destroyed scanner, THE Scan_Registry SHALL do nothing and not throw.
10. WHEN `mountScanner` is called while a scanner is mounted, THE Scan_Registry SHALL destroy the existing scanner first.

### Requirement 11: Single Highlight And Rap Pulse

**User Story:** As a switch user, I want exactly one visible highlight and a visible acknowledgement of my press, so that I know where I am.

#### Acceptance Criteria

1. WHILE at least one element is registered, THE Scan_Registry SHALL keep `data-scan-active="true"` on exactly one element.
2. WHEN the Highlight changes, THE Scan_Registry SHALL set `document.body.dataset.scanStep` to the decimal string of the new `step`.
3. WHEN a Press is accepted, THE Scan_Registry SHALL show a Rap_Pulse on the Highlighted element, with at most one Rap_Pulse visible at a time.
4. WHEN a Press is accepted and the Scan_Engine returns `selected`, THE Scan_Registry SHALL call `run()` on the matching ScanAction exactly once.
5. WHEN a Press is ignored by the Refractory_Window, THE Scan_Registry SHALL show no Rap_Pulse, call no `run()`, and leave `data-scan-active` and `document.body.dataset.scanStep` unchanged.
6. WHEN a Press is accepted and the Scan_Engine returns `selected` as null because a Row was entered, THE Scan_Registry SHALL show a Rap_Pulse and SHALL NOT call `run()`.

### Requirement 12: Expose The Knock API

**User Story:** As a test harness author, I want a stable global to read state and trigger actions, so that automation can drive any app.

#### Acceptance Criteria

1. WHEN `mountScanner` is called, THE Scan_Registry SHALL set `window.__knock` to a Knock_API whose `screen` is a string or undefined, `active` is a string or null, `step` is a non-negative integer, and `actions()`, `run(id)`, and `snapshot()` are functions.
2. THE Knock_API `active` SHALL equal the id of the element with `data-scan-active="true"`, or null when no element has it.
3. THE Knock_API `step` SHALL equal `Number(document.body.dataset.scanStep)`, or 0 when `document.body.dataset.scanStep` is unset.
4. WHEN `run(id)` is called with a registered action id, THE Knock_API SHALL call that action's `run()` exactly once and synchronously, without needing a Press or a Highlight on that action.
5. IF `run(id)` is called with an unregistered id, THEN THE Knock_API SHALL throw an Error whose message contains the id and SHALL NOT call any `run()`.
6. THE Knock_API `snapshot()` SHALL return the current value of the `snapshot` option as JSON-serializable data.
7. THE Knock_API `actions()` SHALL return one `{ id, label }` entry per registered action, or an empty array when none is registered.

### Requirement 13: Test Registry Without jsdom

**User Story:** As a maintainer, I want registry tests that run without a DOM package, so that the dependency set stays small.

#### Acceptance Criteria

1. THE Scan_Registry tests SHALL run under vitest with a repository-local fake DOM and finish with 0 failures.
2. THE Scan_Registry tests SHALL NOT import `jsdom`, `happy-dom`, or any other DOM-emulation package, and `package.json` SHALL list none.
3. THE fake DOM SHALL support every operation the Scan_Registry uses: attributes, `dataset`, querying by attribute, keydown dispatch including `repeat`, `setInterval` through fake timers, and URL search parameters.
4. IF a test needs a DOM feature the fake DOM does not support, THEN THE test SHALL fail and name the missing feature.
5. IF a DOM package is required, THEN THE implementer SHALL stop before any install, name the package and the reason, and wait for approval.

### Requirement 14: Lint Pointer-Only Handlers

**User Story:** As a maintainer, I want a lint test that blocks pointer-only code in apps, so that every action stays reachable by the switch.

#### Acceptance Criteria

1. THE Scan_Lint test SHALL be named "no pointer-only handlers in apps" and SHALL read every `.ts` file under `apps/` at any depth.
2. IF a file calls `addEventListener` with a first argument that is a string literal (single, double, or backtick quotes) starting with `pointer`, `mouse`, `touch`, or `drag`, or equal to `drop` (case-insensitive), THEN THE Scan_Lint SHALL fail and name the file path and the 1-based line.
3. IF a file contains the case-sensitive text `draggable`, THEN THE Scan_Lint SHALL fail and name the file path and the 1-based line.
4. IF a file assigns a property whose name starts with `onpointer`, `onmouse`, or `ondrag`, THEN THE Scan_Lint SHALL fail and name the file path and the 1-based line.
5. WHEN no `.ts` file under `apps/` matches, THE Scan_Lint SHALL pass.
6. WHEN several matches exist, THE Scan_Lint SHALL report every match and not only the first.
7. IF `apps/` is missing or a file under it is unreadable, THEN THE Scan_Lint SHALL fail and name the path.

### Requirement 15: Run Tests On Save

**User Story:** As a developer, I want tests to run when I save kit or app code, so that regressions surface immediately.

#### Acceptance Criteria

1. THE Save_Hook SHALL be a JSON file at `.kiro/hooks/kit-tests-on-save.json` with shape `{"version":"v1","hooks":[{"name","trigger","description","matcher","action":{"type","prompt"}}]}`, where `hooks` has exactly one entry and every field is a non-empty string.
2. THE Save_Hook SHALL use trigger `PostFileSave` and matcher `(^|.*[\\/])(kit|apps)[\\/](.*[\\/])?[^\\/]+\.tsx?$`.
3. THE Save_Hook SHALL use action type `agent` and SHALL NOT contain a shell command in `action`.
4. THE Save_Hook SHALL use the prompt "Run npx vitest --run. If any test fails, state the failing test or property name and its counterexample, then fix the code so all tests pass and run them again."
5. WHEN a saved file path matches the matcher, THE Save_Hook SHALL start the agent prompt once, and WHEN a saved file path does not match, THE Save_Hook SHALL start none.
6. WHEN tasks are executed, THE implementer SHALL create the Save_Hook last, only after `npx vitest --run` exits 0.
7. IF the Save_Hook is not valid JSON or has the wrong shape, THEN THE implementer SHALL treat the task as incomplete.

### Requirement 16: Follow Shell Rules

**User Story:** As a Windows user, I want the shell usage to leave no stray files, so that the repository stays clean.

#### Acceptance Criteria

1. THE implementer SHALL NOT create temporary or log files from the shell, and redirection (`>`, `>>`), `Tee-Object`, and `Start-Transcript` count as file creation.
2. THE implementer SHALL NOT use `Remove-Item`, `Set-Content`, `Out-File`, or their aliases (`rm`, `del`, `ri`, `sc`).
3. THE implementer SHALL read command output by piping, for example `npm test 2>&1 | Out-String`.
4. THE implementer SHALL write source files with the file-writing tool and not with shell here-strings.
5. THE implementer SHALL run local binaries with `npx --no-install`.
6. IF a command would break these rules, THEN THE implementer SHALL NOT run it.
7. WHEN a task ends, THE implementer SHALL confirm that `git status --porcelain` shows only intended source changes.

### Requirement 17: Commit At The End

**User Story:** As the repository owner, I want one commit at the end, so that history shows the feature as a unit.

#### Acceptance Criteria

1. WHEN the full suite exits 0 and the Save_Hook exists, THE implementer SHALL run `git add -A` from the repository root.
2. WHEN `git add -A` exits 0, THE implementer SHALL run `git commit -m "feat(kit): scan engine, switch, registry from EARS spec; lint test; save hook"` exactly once.
3. IF tests fail or the Save_Hook is missing, THEN THE implementer SHALL NOT run `git add` or `git commit` and SHALL report which condition failed.
4. IF `git add` or `git commit` fails, THEN THE implementer SHALL NOT retry with `--force`, `--no-verify`, or `--amend` and SHALL report the command and its exit code.
5. WHEN the commit completes, THE implementer SHALL confirm that `git status --porcelain` prints nothing and that the commit count increased by exactly one.

### Requirement 18: Follow Steering Rules

**User Story:** As a switch user, I want the kit to follow the steering rules, so that no input other than the switch is ever needed.

#### Acceptance Criteria

1. THE Scan_Registry SHALL NOT call `addEventListener` for `pointer*`, `mouse*`, `touch*`, `drag*`, `drop`, or `click` events on any element, `document`, or `window`.
2. THE Scan_Registry SHALL NOT set the `draggable` attribute or property.
3. THE `kit/ghost/ghost.js` file SHALL contain zero `import` statements, zero dynamic `import()` calls, and zero `export` statements.
4. THE kit TypeScript files SHALL import sibling modules with relative paths ending in `.ts`.
5. WHEN every registered action is run using only Space or Enter keydown events, THE Scan_Registry SHALL complete each action without any pointer, mouse, touch, drag, arrow-key, or other-key event.