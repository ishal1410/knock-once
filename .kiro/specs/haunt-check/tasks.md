# Implementation Plan: haunt-check

## Overview

Implement the `haunt-check` CLI in `kit/haunt-check/` as TypeScript, split into pure modules (`args.ts`, `kit-search.ts`, `classify.ts`, `report.ts`) and browser-driving modules (`server.ts`, `browser.ts`, `detect.ts`, `switch-select.ts`, `kit-runner.ts`, `discover.ts`, `runs.ts`, `page-runner.ts`, `ghost-replay.ts`, `cli.ts`), plus the plain-JS `kit/ghost/ghost.js`. Tests use Vitest and fast-check (already installed). Sibling TypeScript imports use explicit `.ts` extensions; `kit/ghost/ghost.js` has no imports. No new dependency is added except `playwright-core`, installed in task 1.

Execution constraints for this task list:
- All tasks run in sequence without stopping between them once started.
- Reading and searching files use built-in tools only (never shell `cat`, `type`, `grep`, `Get-Content`, etc.).
- Every file is created or edited with the built-in write/edit tools, never with shell redirection, `Set-Content`, `Out-File`, `Add-Content`, or heredocs.
- Shell commands are limited to exactly: `npm install playwright-core`, `npx --no-install vitest`, `npx --no-install tsc`, `npm test`, `npm run haunt-check`, `git add <specific files>`, `git commit`, `git status`, `git log`. No other shell command runs, and `git add -A` never runs.
- No temporary files of any kind.

## Tasks

- [x] 1. Project setup and pure argument parsing
  - [x] 1.1 Install `playwright-core` as a dev dependency
    - Run `npm install playwright-core` (this is the only install task; the project already has Edge available via the `msedge` channel)
    - _Requirements: 1.5_

  - [x] 1.2 Create `kit/haunt-check/args.ts`
    - Export `Options` and `parseArgs(argv)` parsing `<target> [--dwell N] [--ghost] [--scan-budget N]`
    - Return `{ error: string }` for a missing target, a non-numeric `--dwell`, or a non-numeric `--scan-budget`; default `scanBudget` to 30 when omitted
    - _Requirements: 1.1, 4.6_

  - [ ]* 1.3 Write unit tests for `args.ts` in `kit/haunt-check/args.test.ts`
    - Cover a bare target, `--dwell 60`, `--ghost`, `--scan-budget 10`, combinations, a missing target, and a non-numeric `--dwell`/`--scan-budget`
    - _Requirements: 1.1, 4.6_

- [x] 2. Pure report shape and round trip
  - [x] 2.1 Create `kit/haunt-check/report.ts`
    - Export `Report`, `OperationRecord`, `Trap`, `OpClass`, `buildReport(input)`, and `reportPath(target)`
    - `buildReport` sets `ok` to `false` when any operation's `class` is not `PASS` or `traps.length > 0`, otherwise `true`; sets `worstScanSteps` to the maximum `scanSteps` over operations (0 for an empty list)
    - `reportPath` strips a trailing `.html` from a file target's base name, or returns an App_Dir target's last path segment
    - _Requirements: 10.1, 10.2, 10.5, 10.6_

  - [ ]* 2.2 Write property tests for `report.ts` in `kit/haunt-check/report.test.ts`
    - **Property 1: Report round trip**
    - **Validates: Requirements 10.7**
    - **Property 2: Report ok reflects operations and traps**
    - **Validates: Requirements 10.5, 10.6, 6.3, 9.3**
    - **Property 4: Report path derivation**
    - **Validates: Requirements 10.1**
    - Each property is its own `it(...)` with `{ numRuns: 100 }` and a `// Feature: haunt-check, Property N` comment

- [x] 3. Pure kit-mode state search
  - [x] 3.1 Create `kit/haunt-check/kit-search.ts`
    - Export `KitState`, `stateKey(state)`, `KitNode`, a pure frontier/visited-set stepper for BFS over externally-discovered `{ state, path }` values, and `findTraps(edges, startKey)`
    - `stateKey` joins `screen` with the action ids sorted and comma-joined
    - `findTraps` walks edges backward from each known key and returns a `Trap` for every key from which `startKey` is unreachable, carrying that key's recorded selector and Path
    - _Requirements: 3.2, 3.5, 6.1, 6.2_

  - [ ]* 3.2 Write property tests for `kit-search.ts` in `kit/haunt-check/kit-search.test.ts`
    - **Property 3: State key identifies kit states**
    - **Validates: Requirements 3.2**
    - **Property 5: Trap detection matches backward reachability**
    - **Validates: Requirements 6.1, 6.2, 9.2**
    - Generate small graphs (a handful of keys, random edges, each edge carrying a short Path) for Property 5

- [x] 4. Pure classification logic
  - [x] 4.1 Create `kit/haunt-check/classify.ts`
    - Export `StateDigest`, `digestsEqual(a, b)`, `OpClass`, `classifyKit(switchOk, matches)`, and `classifyPage(kind, pointerChanged, switchChanged, extraKeysChanged)`
    - `classifyKit`: `FAIL-UNREACHABLE` when `!switchOk` or `!matches`, else `PASS`
    - `classifyPage`: `FAIL-EXTRA-KEYS` when `extraKeysChanged && !switchChanged`; else, when `pointerChanged && !switchChanged`, `FAIL-DRAG-ONLY` for `kind === 'drag'`, `FAIL-HOVER-ONLY` for `kind === 'hover'`, and `FAIL-POINTER-ONLY` for every other kind; else `PASS`
    - _Requirements: 5.3, 5.4, 8.5, 8.6, 8.7_

  - [ ]* 4.2 Write property and unit tests for `classify.ts` in `kit/haunt-check/classify.test.ts`
    - **Property 6: Classification is a pure function of observed booleans**
    - **Validates: Requirements 5.3, 5.4, 8.5, 8.6, 8.7**
    - Add unit tests naming each Requirement 5.3/5.4/8.5/8.6/8.7 case explicitly
    - _Requirements: 5.3, 5.4, 8.5, 8.6, 8.7_

- [x] 5. Checkpoint - Ensure all tests pass
  - Run `npx --no-install vitest --run` and resolve any failure before continuing
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Static server and browser launch
  - [x] 6.1 Create `kit/haunt-check/server.ts`
    - Export `startStaticServer(rootDir)` returning `{ url, stop }`, using Node's built-in `http` module on an ephemeral localhost port
    - _Requirements: 1.2, 1.3, 1.6_

  - [x] 6.2 Create `kit/haunt-check/browser.ts`
    - Export `launchBrowser(headed)` returning `{ browser, close }` via `playwright-core`'s `chromium.launch({ channel: 'msedge', headless: !headed })`, and `freshPage(browser, url)` opening a new page navigated to `url`
    - _Requirements: 1.5, 1.6, 3.1, 5.2, 8.1, 8.2_

  - [x] 6.3 Create `kit/haunt-check/detect.ts`
    - Export `detectMode(page)` polling for `window.__knock` up to 3000 ms, resolving `'kit'` or `'page'`
    - _Requirements: 2.1, 2.2_

- [x] 7. Switch-timed selection in kit mode
  - [x] 7.1 Create `kit/haunt-check/switch-select.ts`
    - Export `switchSelectAction(page, actionId, scanBudget)` returning `{ ok, scanSteps }`
    - Poll `window.__knock.active` and `document.body.dataset.scanStep` in-page; send `page.keyboard.press(' ')` only when the active element or row matches the target action; count each `scanStep` change as one Scan_Step; never use the mouse or any other key; return `ok: false` once `scanBudget` Scan_Steps pass without success; a missed press costs one cycle and the loop retries within budget
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.7_

- [x] 8. Kit-mode runner and wiring
  - [x] 8.1 Create `kit/haunt-check/kit-runner.ts`
    - Orchestrate: fresh page, read the start `KitState` (`window.__knock.screen` and `actions()` ids), drive the `kit-search.ts` BFS stepper using `switchSelectAction` for Path replay on fresh pages per visited state and action, run an Oracle_Run (`window.__knock.run(id)`) on a separate fresh page replayed to the same Path, and compare via `classify.ts`
    - Record `worstScanSteps`, `OperationRecord` entries, and `Trap` entries (via `findTraps` over the recorded edges) for `report.ts`
    - If a Path replay fails to reach a state, record the affected action as `FAIL-UNREACHABLE` and continue
    - _Requirements: 3.1, 3.3, 3.4, 3.6, 3.7, 5.1, 5.2, 5.5, 2.3, 2.4, 2.5_

- [x] 9. Operation discovery and page-mode runs
  - [x] 9.1 Create `kit/haunt-check/discover.ts`
    - Export `discoverOperations(page)` using a CDP session's `DOMDebugger.getEventListeners` on every visible element and every ancestor up to `document`/`window`, attributing ancestor-found listeners to visible descendants, flagging `draggable=true`, pointer-listening `<canvas>`, `[role=slider]`, and mouseenter/mouseover listeners, and assigning each discovered operation a stable `id`, CSS `selector`, and `kind`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

  - [x] 9.2 Create `kit/haunt-check/runs.ts`
    - Export `pointerRun(page, op)`, `switchRun(page, op)`, and `tabCycleCheck(page)`
    - `pointerRun` performs click, HTML5 drag, canvas `pointerdown`, or hover by `op.kind`; `switchRun` presses only Tab to advance and Enter or Space to select, recording `{ selector, key }` steps and never arrow keys, Home, or End; `tabCycleCheck` presses Tab up to `focusableCount + 2` times and returns a `Trap` if focus revisits an element before every focusable element was seen
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.8, 9.1, 9.2_

  - [x] 9.3 Create `kit/haunt-check/page-runner.ts`
    - Orchestrate `discoverOperations`, then for each discovered operation run `pointerRun` and `switchRun` on separate fresh pages, compute `StateDigest`s, classify via `classify.ts`, and run `tabCycleCheck` once for the page-level Trap check
    - Set `worstScanSteps` to 0 and each operation's `scanSteps` to its `switchRun`'s Tab count
    - _Requirements: 8.5, 8.6, 8.7, 9.3, 10.8_

- [x] 10. Checkpoint - Ensure all tests pass
  - Run `npx --no-install vitest --run` and resolve any failure before continuing
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Ghost replay and CLI assembly
  - [x] 11.1 Create `kit/ghost/ghost.js` (only if it does not already exist)
    - Plain JavaScript, no imports; expose `window.knockGhost = { replay(switchPath, selector) { ... } }` that focuses each step's selector and dispatches a matching `KeyboardEvent` with a visible pause between steps
    - _Requirements: 11.5_

  - [x] 11.2 Create `kit/haunt-check/ghost-replay.ts`
    - Export `ghostReplayFirstFailure(page, report)` that injects `kit/ghost/ghost.js` via `page.addScriptTag`, finds the first operation whose class is not `PASS` (or the first trap) and calls `window.knockGhost.replay(...)` on it, or prints a message and skips when nothing failed
    - _Requirements: 11.1, 11.2, 11.3, 11.4_

  - [x] 11.3 Create `kit/haunt-check/cli.ts`
    - Resolve the Target (HTML file path or `dist/<dir>/index.html` for an App_Dir); on a missing path, print the missing path and `process.exit(2)` without starting the server or browser
    - Start `server.ts`, launch `browser.ts` (headed when `--ghost`), run `detect.ts`, dispatch to `kit-runner.ts` or `page-runner.ts`, call `ghost-replay.ts` when `--ghost` is set, build and write the Report via `report.ts` to `reports/<name>.json` (creating the `reports` directory if missing), print one console line per operation with its id, class, selector, and scanSteps, stop the server and close the browser in a `finally`, and exit 1 when `report.ok` is false or 0 when true
    - Add the npm script `"haunt-check": "node kit/haunt-check/cli.ts"` to `package.json`
    - _Requirements: 1.1, 1.4, 1.6, 1.7, 2.5, 10.3, 10.4, 10.5, 10.6_

- [x] 12. Checkpoint - Ensure all tests pass
  - Run `npx --no-install vitest --run` and resolve any failure before continuing
  - Run `npx --no-install tsc` and resolve any type error before continuing
  - Ensure all tests pass, ask the user if questions arise.

- [-] 13. Final verification and commit
  - Run `npm test` and confirm it exits 0 without launching a browser, including the new `kit/haunt-check/*.test.ts` files alongside the existing kit, jack, and rapping-table tests
  - Run `npm run build` if `dist/` is required for `apps/jack`, then run `npm run haunt-check -- fixtures/g1/kanban.html` and record its real exit code and the written `reports/kanban.json` contents, confirming the card drag operations are classified `FAIL-DRAG-ONLY`
  - Run `npm run haunt-check -- apps/jack` and record its real exit code and the written `reports/jack.json` contents
  - Report both exit codes plainly; do not mask a non-zero exit code as success
  - Run `git status` to see changed files, then `git add` naming each changed/created file under `kit/haunt-check/`, `kit/ghost/ghost.js`, `package.json`, `package-lock.json`, and `reports/kanban.json`/`reports/jack.json` individually (never `git add -A`)
  - Run `git commit -m "feat: haunt-check one-switch operability checker"`
  - Run `git log -1 --format=%H` and report the resulting commit hash
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5_

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP; they are not implemented automatically per workflow rules on optional sub-tasks, but in this plan every non-optional task is required and runs in sequence without stopping.
- Pure modules (`args.ts`, `report.ts`, `kit-search.ts`, `classify.ts`) are tested by Vitest without a browser; browser-driving modules are exercised only through `npm run haunt-check` in task 13.
- Shell use is restricted to the commands listed in the Overview; all file creation and editing uses built-in write/edit tools.
- Checkpoints ensure incremental validation before browser-dependent modules are wired together.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3", "2.1", "3.1", "4.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "4.2"] },
    { "id": 3, "tasks": ["6.1", "6.2", "6.3"] },
    { "id": 4, "tasks": ["7.1", "9.1"] },
    { "id": 5, "tasks": ["8.1", "9.2"] },
    { "id": 6, "tasks": ["9.3"] },
    { "id": 7, "tasks": ["11.1"] },
    { "id": 8, "tasks": ["11.2"] },
    { "id": 9, "tasks": ["11.3"] }
  ]
}
```
