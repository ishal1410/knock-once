# Requirements Document

## Introduction

haunt-check is a runtime walker in `kit/haunt-check/` that checks whether one switch can perform every operation of a real page. It drives a real browser (installed Microsoft Edge through playwright-core) and never uses a hand-written model of the page. Kit apps (pages exposing `window.__knock`) are checked by a breadth-first search over real states using Space presses timed to the scan highlight. Any other page is checked with an emulated scanner (Tab advances, Enter or Space selects) and a comparison of pointer outcomes against switch outcomes. The tool writes a JSON report and exits 1 when any operation fails or a trap exists.

Execution constraints carried into design and tasks:
- After `tasks.md` is written, all tasks run in order without stopping between them.
- Files are read and searched only with built-in tools. Shell use is limited to `npm install playwright-core`, `npx --no-install vitest`, `npx --no-install tsc`, `npm test`, `npm run haunt-check`, `git add <files>`, `git commit`, `git status` and `git log`.
- No temporary files. No Remove-Item, Set-Content, Out-File or Add-Content. Never `git add -A`.
- Real exit codes and the commit hash are reported.
- TypeScript files import siblings with explicit `.ts` extensions so the CLI runs with plain node. `kit/ghost/ghost.js` is plain JavaScript with no imports.

## Glossary

- **Haunt_Check**: The CLI tool in `kit/haunt-check/` described by this document.
- **Target**: The CLI argument, either an HTML file path or an app directory.
- **App_Dir**: A Target that is a directory, such as `apps/jack`. Its build output is `dist/<dir>/index.html`.
- **Static_Server**: The built-in Node HTTP server that serves files on localhost.
- **Browser_Driver**: The playwright-core `chromium.launch({ channel: "msedge" })` instance used for all page runs.
- **Kit_App**: A page where `window.__knock` exists.
- **Plain_Page**: A page where `window.__knock` does not exist.
- **Knock_API**: `window.__knock` with `screen`, `active`, `step`, `actions()`, `run(id)` and `snapshot()`.
- **Dwell**: Milliseconds the scan highlight stays on one element, set by the `?dwell=` URL parameter.
- **Scan_Step**: One change of `document.body.dataset.scanStep`.
- **State**: A Kit_App state keyed by `window.__knock.screen` plus the sorted list of `window.__knock.actions()` ids.
- **Path**: The ordered list of switch selections that leads from the start State to a State.
- **Switch_Select**: Selecting an action using only Space presses timed to the scan highlight, where a press happens when the highlighted element is the action element or its row.
- **Oracle_Run**: In a fresh page, replaying a Path and then calling `window.__knock.run(id)`.
- **Scan_Budget**: The maximum Scan_Steps allowed to select one action. The default is 30.
- **Operation**: One thing a user can do on a page, such as an action id in a Kit_App or a discovered interactive element behavior in a Plain_Page.
- **Pointer_Run**: Performing an Operation with the mouse in a fresh page.
- **Switch_Run**: Performing an Operation in a fresh page using only Tab for advance and Enter or Space for select.
- **State_Digest**: A comparable summary of page state containing innerHTML length, aria-valuenow, aria-pressed, aria-selected and aria-checked values, class names, and visible text such as scores.
- **Trap**: In a Kit_App, a reachable State from which the start State cannot be reached by Switch_Selects. In a Plain_Page, a focus cycle that Tab cannot leave.
- **Operation_Class**: One of PASS, FAIL-UNREACHABLE, FAIL-DRAG-ONLY, FAIL-POINTER-ONLY, FAIL-HOVER-ONLY, FAIL-EXTRA-KEYS.
- **Report**: The JSON file `reports/<name>.json`.
- **worstScanSteps**: The maximum Scan_Steps over all Operations of a run.
- **Ghost**: The script `kit/ghost/ghost.js`, exposing `window.knockGhost.replay(switchPath, selector)`.

## Requirements

### Requirement 1: Command-line entry

**User Story:** As a developer, I want to run one command against a page or app, so that I get a pass or fail verdict for single-switch operability.

#### Acceptance Criteria

1. THE Haunt_Check SHALL provide the npm script `haunt-check` so that `npm run haunt-check -- <target> [--dwell N] [--ghost]` runs the tool.
2. WHEN the Target is an HTML file path, THE Haunt_Check SHALL load that file through the Static_Server.
3. WHEN the Target is an App_Dir, THE Haunt_Check SHALL serve `dist/<dir>/index.html` through the Static_Server on localhost.
4. IF the Target does not exist or the App_Dir build output is missing, THEN THE Haunt_Check SHALL print a message naming the missing path and exit with code 2.
5. THE Haunt_Check SHALL launch the Browser_Driver with `chromium.launch({ channel: "msedge" })` and SHALL NOT download a browser.
6. WHEN a run finishes, THE Haunt_Check SHALL stop the Static_Server and close the browser.
7. THE Haunt_Check SHALL write TypeScript files that import sibling files with explicit `.ts` extensions.

### Requirement 2: Mode detection

**User Story:** As a developer, I want the tool to detect whether a page is a kit app, so that the correct method is used without configuration.

#### Acceptance Criteria

1. WHEN the loaded page defines `window.__knock`, THE Haunt_Check SHALL run in mode "kit".
2. WHEN the loaded page does not define `window.__knock` within 3000 ms of load, THE Haunt_Check SHALL run in mode "page".
3. WHERE the `--dwell N` option is given, THE Haunt_Check SHALL use N milliseconds as Dwell.
4. WHILE mode is "kit" and no `--dwell` option is given, THE Haunt_Check SHALL load pages with `?dwell=60`.
5. THE Haunt_Check SHALL record the Dwell used in the Report field `dwellMs`.

### Requirement 3: Breadth-first state search

**User Story:** As a developer, I want a breadth-first search over real states, so that no hand-written model can hide a problem.

#### Acceptance Criteria

1. WHEN mode is "kit", THE Haunt_Check SHALL compute the start State from a fresh page.
2. WHEN mode is "kit", THE Haunt_Check SHALL explore States breadth-first, keying each State by `window.__knock.screen` and the sorted `window.__knock.actions()` ids.
3. WHEN visiting a State, THE Haunt_Check SHALL, for every action id in that State, load a fresh page and replay the Path to that State.
4. WHEN a Path step is replayed, THE Haunt_Check SHALL perform it with Switch_Select and SHALL NOT call `window.__knock.run`.
5. WHEN an action selection yields a State not yet seen, THE Haunt_Check SHALL add that State to the search queue with its Path.
6. THE Haunt_Check SHALL NOT use any hand-written model of the page.
7. IF a State cannot be reached again because a Path replay fails, THEN THE Haunt_Check SHALL record the affected action as FAIL-UNREACHABLE.

### Requirement 4: Switch selection

**User Story:** As a developer, I want each action selected with Space presses timed to the scan highlight, so that the result reflects real single-switch use.

#### Acceptance Criteria

1. WHEN performing Switch_Select, THE Haunt_Check SHALL press Space only when the element with `data-scan-active="true"` is the action element or its row (the element with the matching `data-scan-group`).
2. WHEN performing Switch_Select, THE Haunt_Check SHALL count Scan_Steps as changes of `document.body.dataset.scanStep`.
3. WHEN performing Switch_Select, THE Haunt_Check SHALL use only Space key presses and SHALL NOT use mouse, touch or other keys.
4. WHEN a row is highlighted and pressed, THE Haunt_Check SHALL continue pressing Space on the highlight that matches the action element within the row.
5. IF the action is not selected within the Scan_Budget, THEN THE Haunt_Check SHALL classify the action as FAIL-UNREACHABLE.
6. WHERE a Scan_Budget option is configured, THE Haunt_Check SHALL use it, and otherwise THE Haunt_Check SHALL use 30 Scan_Steps.
7. WHEN a press is missed, THE Haunt_Check SHALL wait for the next scan cycle and retry within the Scan_Budget.

### Requirement 5: Oracle comparison

**User Story:** As a developer, I want the switch result compared with the page's own action effect, so that a selection that does nothing or the wrong thing is caught.

#### Acceptance Criteria

1. WHEN an action has been selected by Switch_Select, THE Haunt_Check SHALL read `window.__knock.snapshot()` and `window.__knock.screen`.
2. WHEN checking an action, THE Haunt_Check SHALL perform an Oracle_Run in a fresh page with the same Path.
3. WHEN the switch snapshot and screen equal the Oracle_Run snapshot and screen, THE Haunt_Check SHALL classify the action as PASS.
4. IF the switch snapshot or screen differs from the Oracle_Run result, THEN THE Haunt_Check SHALL classify the action as FAIL-UNREACHABLE and record both values in the console output.
5. THE Haunt_Check SHALL compute worstScanSteps as the maximum Scan_Steps over all actions.

### Requirement 6: Kit app traps

**User Story:** As a developer, I want traps in kit apps found, so that a user cannot get stuck.

#### Acceptance Criteria

1. WHEN the kit search finishes, THE Haunt_Check SHALL check for every reachable State that the start State is reachable by Switch_Selects.
2. IF a reachable State has no Switch_Select path to the start State, THEN THE Haunt_Check SHALL add a Trap entry with that State's selector and Path.
3. WHEN at least one Trap exists, THE Haunt_Check SHALL set `ok` to false.

### Requirement 7: Operation discovery

**User Story:** As a developer, I want operations discovered on any page, including delegated listeners, so that nothing is missed.

#### Acceptance Criteria

1. WHEN mode is "page", THE Haunt_Check SHALL open a CDP session and call `DOMDebugger.getEventListeners` on every visible element.
2. WHEN mode is "page", THE Haunt_Check SHALL also call `DOMDebugger.getEventListeners` on every ancestor of each visible element up to `document` and `window`.
3. WHEN a listener is found on an ancestor, THE Haunt_Check SHALL attribute the Operation to each visible descendant element that the delegated handler can receive events from.
4. THE Haunt_Check SHALL flag elements with `draggable=true`, `<canvas>` elements with pointer listeners, elements with `[role=slider]`, and elements with mouseenter or mouseover listeners as Operations.
5. THE Haunt_Check SHALL assign each discovered Operation an id and a CSS selector.
6. WHEN the page is the fixture `fixtures/g1/kanban.html`, THE Haunt_Check SHALL discover the card drag Operations from listeners on the board element.

### Requirement 8: Pointer versus switch comparison

**User Story:** As a developer, I want each page operation tried by pointer and by switch, so that gaps between them are exposed.

#### Acceptance Criteria

1. WHEN checking an Operation, THE Haunt_Check SHALL run a Pointer_Run in a fresh page using click, drag (mouse down, move, up with HTML5 drag events), pointerdown on canvas cells, or hover as fits the Operation.
2. WHEN checking an Operation, THE Haunt_Check SHALL run a Switch_Run in a fresh page using only Tab to advance and Enter or Space to select.
3. THE Haunt_Check SHALL NOT use arrow keys, Home or End in a Switch_Run.
4. WHEN a run ends, THE Haunt_Check SHALL compute a State_Digest.
5. WHEN the Pointer_Run State_Digest equals the Switch_Run State_Digest, THE Haunt_Check SHALL classify the Operation as PASS.
6. WHEN the Pointer_Run changed the State_Digest and the Switch_Run did not, THE Haunt_Check SHALL classify the Operation as FAIL-DRAG-ONLY for drag events, FAIL-POINTER-ONLY for pointer, mouse or canvas events, and FAIL-HOVER-ONLY for hover.
7. WHEN arrows, Home or End change the State_Digest and Tab with Enter or Space do not, THE Haunt_Check SHALL classify the Operation as FAIL-EXTRA-KEYS.
8. THE Haunt_Check SHALL record for each Operation the `switchPath` as a list of `{ selector, key }` steps.

### Requirement 9: Plain page focus traps

**User Story:** As a developer, I want focus traps detected on plain pages, so that keyboard and switch users can always leave.

#### Acceptance Criteria

1. WHEN mode is "page", THE Haunt_Check SHALL press Tab repeatedly, up to the number of focusable elements plus 2.
2. IF focus returns to an element already visited without having passed every focusable element, THEN THE Haunt_Check SHALL add a Trap entry with the selector of the cycle's first element and the Tab `switchPath`.
3. WHEN at least one Trap exists, THE Haunt_Check SHALL set `ok` to false.

### Requirement 10: Report and exit codes

**User Story:** As a developer, I want a stable JSON report and readable console output, so that results can be read by people and tools.

#### Acceptance Criteria

1. WHEN a run finishes, THE Haunt_Check SHALL write `reports/<name>.json`, where name is the HTML file name without `.html` or the last segment of the App_Dir.
2. THE Haunt_Check SHALL write the Report as `{ target, mode, dwellMs, ok, worstScanSteps, operations: [{ id, class, selector, switchPath: [{ selector, key }], scanSteps }], traps: [{ selector, switchPath }] }`.
3. THE Haunt_Check SHALL create the `reports` directory when the directory does not exist.
4. WHEN an Operation has been checked, THE Haunt_Check SHALL print one line containing the id, class, selector and scanSteps.
5. IF any Operation has a class other than PASS or any Trap exists, THEN THE Haunt_Check SHALL set `ok` to false and exit with code 1.
6. WHEN `ok` is true, THE Haunt_Check SHALL exit with code 0.
7. FOR ALL Reports, serializing then parsing the Report SHALL produce an equivalent object (round-trip property).
8. WHEN mode is "page", THE Haunt_Check SHALL set `worstScanSteps` to 0 and each Operation `scanSteps` to the Tab count of its Switch_Run.

### Requirement 11: Ghost replay

**User Story:** As a developer, I want to watch the first failure replayed, so that I can see what a switch user would face.

#### Acceptance Criteria

1. WHERE the `--ghost` option is given, THE Haunt_Check SHALL launch the browser headed.
2. WHERE the `--ghost` option is given, THE Haunt_Check SHALL inject `kit/ghost/ghost.js` into the page.
3. WHERE the `--ghost` option is given and an Operation failed, THE Haunt_Check SHALL call `window.knockGhost.replay(switchPath, selector)` for the first failing Operation.
4. WHERE the `--ghost` option is given and no Operation failed, THE Haunt_Check SHALL skip the replay and print a message that nothing failed.
5. THE Ghost script SHALL be plain JavaScript with no imports so that the script can be injected into any page.

### Requirement 12: Testability

**User Story:** As a developer, I want the tool covered by tests, so that the checker itself is trustworthy.

#### Acceptance Criteria

1. THE Haunt_Check SHALL separate pure logic (argument parsing, state keying, classification, report building, trap detection over a state graph) from browser code, so that the pure logic is testable without a browser.
2. THE Haunt_Check SHALL include vitest tests for the pure logic, including a property test for the Report round trip.
3. WHEN `npm test` runs, THE Haunt_Check SHALL pass its tests without launching a browser.
4. WHEN `npm run haunt-check -- fixtures/g1/kanban.html` runs, THE Haunt_Check SHALL write `reports/kanban.json` and report a FAIL-DRAG-ONLY class for the card drag Operations.
5. WHEN `npm run haunt-check -- apps/jack` runs after a build, THE Haunt_Check SHALL write `reports/jack.json`.
