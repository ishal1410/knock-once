# Design Document: haunt-check

## Overview

`haunt-check` is a Node CLI, invoked as `npm run haunt-check -- <target> [--dwell N] [--ghost]`, that drives a real Microsoft Edge browser through `playwright-core` and decides whether a page can be fully operated using one switch (Space or Enter, timed to a scan highlight, or Tab plus Enter/Space on a plain page). It never models the page by hand: every verdict comes from driving the real DOM and comparing outcomes.

Two modes are auto-detected from the loaded page:

- **Kit mode** — the page exposes `window.__knock` (built by `kit/registry.ts`). The tool explores the app's reachable states breadth-first using only Switch_Selects, replays paths from a clean page for each check, and compares the result against an Oracle_Run that calls `window.__knock.run(id)` directly.
- **Page mode** — the page has no `window.__knock`. The tool discovers operations via Chrome DevTools Protocol (`DOMDebugger.getEventListeners`) on every visible element and its ancestors, then compares a `Pointer_Run` (mouse/drag/hover) against a `Switch_Run` (Tab to advance, Enter/Space to select) by diffing a `State_Digest`.

The tool writes `reports/<name>.json` and exits 1 if any operation fails or a trap is found, 0 otherwise, 2 for a bad target.

The implementation lives in `kit/haunt-check/`. Pure decision logic (argument parsing, state keying, BFS over an abstract graph, classification, report shape, trap detection) is split from browser-driving code so the pure logic is testable under Vitest without Playwright, matching the existing split between `kit/scan-engine.ts` (pure) and `kit/registry.ts` (DOM-driving).

## Architecture

```mermaid
flowchart TD
    CLI["cli.ts<br/>arg parsing, exit code"] --> Server["server.ts<br/>static file server"]
    CLI --> Browser["browser.ts<br/>playwright-core launch/page"]
    Browser --> Detect["detect.ts<br/>mode detection"]
    Detect -->|kit| KitRunner["kit-runner.ts<br/>BFS driver"]
    Detect -->|page| PageRunner["page-runner.ts<br/>operation driver"]
    KitRunner --> KitPure["kit-search.ts (pure)<br/>state keys, BFS, trap check"]
    PageRunner --> PagePure["classify.ts (pure)<br/>digest diff, classification"]
    KitRunner --> SwitchSel["switch-select.ts<br/>scan-timed Space presses in-page"]
    PageRunner --> Discover["discover.ts<br/>CDP getEventListeners"]
    PageRunner --> Runs["runs.ts<br/>pointer/switch run execution"]
    KitRunner --> Report["report.ts (pure)<br/>build/serialize Report"]
    PageRunner --> Report
    CLI --> Ghost["ghost-replay.ts<br/>inject kit/ghost/ghost.js, headed replay"]
    Report --> CLI
```

Pure modules (`kit-search.ts`, `classify.ts`, `report.ts`, `args.ts`) have no Playwright or DOM import and are unit/property tested directly. Browser-driving modules (`browser.ts`, `kit-runner.ts`, `page-runner.ts`, `switch-select.ts`, `discover.ts`, `runs.ts`, `ghost-replay.ts`, `server.ts`) are exercised by `npm run haunt-check` against the real fixtures, not by `npm test`.

All TypeScript files in `kit/haunt-check/` import sibling files with explicit `.ts` extensions, matching `kit/registry.ts` and `apps/jack/*.ts`.

## Components and Interfaces

### `kit/haunt-check/args.ts` (pure)

```ts
export type Options = { target: string; dwellMs: number | null; ghost: boolean; scanBudget: number };
export function parseArgs(argv: string[]): Options | { error: string };
```

- Parses `<target> [--dwell N] [--ghost] [--scan-budget N]`. Missing or non-numeric `--dwell`/`--scan-budget` values are an `{ error }` result; the CLI prints the message and exits 2.

### `kit/haunt-check/cli.ts`

- Entry point registered as the `haunt-check` npm script (`node kit/haunt-check/cli.ts` via a `tsx`-free plain-node run — see Testing Strategy for the node/tsc split already used by this repo's `npx --no-install tsc` check).
- Resolves the Target: an HTML file path, or an App_Dir whose build output is `dist/<dir>/index.html`.
- On a missing Target or missing build output, prints the missing path and calls `process.exit(2)` without starting the server or browser.
- Starts `server.ts`, launches `browser.ts`, runs `detect.ts`, dispatches to `kit-runner.ts` or `page-runner.ts`, writes the Report via `report.ts`, stops the server and closes the browser in a `finally`, and exits 1 or 0 based on `report.ok`.

### `kit/haunt-check/server.ts`

```ts
export function startStaticServer(rootDir: string): Promise<{ url: string; stop: () => Promise<void> }>;
```

- Node `http` server (no new dependency) serving `rootDir` on an ephemeral localhost port. For a file Target, `rootDir` is the file's directory and the url points at the file name; for an App_Dir, `rootDir` is `dist/<dir>` and the url points at `index.html`.

### `kit/haunt-check/browser.ts`

```ts
export function launchBrowser(headed: boolean): Promise<{ browser: Browser; close: () => Promise<void> }>;
export function freshPage(browser: Browser, url: string): Promise<Page>;
```

- Wraps `playwright-core`'s `chromium.launch({ channel: 'msedge', headless: !headed })`. Every Path replay and Oracle_Run / Pointer_Run / Switch_Run opens its own page via `freshPage` so prior state cannot leak, per Requirements 3.1, 5.2, 8.1, 8.2.

### `kit/haunt-check/detect.ts`

```ts
export function detectMode(page: Page): Promise<'kit' | 'page'>;
```

- Polls `page.evaluate(() => Boolean((window as any).__knock))` up to 3000 ms (Requirement 2.2).

### `kit/haunt-check/kit-search.ts` (pure)

```ts
export type KitState = { screen: string | undefined; actionIds: string[] };
export function stateKey(s: KitState): string;
export type KitNode = { key: string; state: KitState; path: string[] };
export function bfsPlan(start: KitState, expand: (path: string[]) => ...): ...
export function findTraps(edges: Map<string, { from: string; path: string[] }[]>, startKey: string): Trap[];
```

- `stateKey` is `screen + '|' + actionIds.slice().sort().join(',')`, giving State identity per Requirement 3.2.
- Because expansion requires driving a real page, `bfsPlan` is expressed as a pure frontier/visited-set stepper: callers feed it one discovered `{ state, path }` at a time and ask what to explore next, so the queueing and dedup logic (Requirement 3.5) is pure and testable, while `kit-runner.ts` supplies the actual page interactions.
- `findTraps` walks the recorded edges backward from each reachable key to see if the start key is reachable (Requirement 6.1, 6.2); unreachable nodes become `Trap` entries carrying the node's selector and Path.

### `kit/haunt-check/switch-select.ts`

```ts
export function switchSelectAction(
  page: Page, actionId: string, scanBudget: number
): Promise<{ ok: true; scanSteps: number } | { ok: false; scanSteps: number }>;
```

- In-page polling loop: reads `window.__knock.active` and `document.body.dataset.scanStep`; when the active element/row matches the target action id's element (matched by `data-scan-action` / `data-scan-group`, mirroring `kit/registry.ts`'s attributes), sends a `Space` keydown via `page.keyboard.press(' ')`. Counts each observed `scanStep` change as one Scan_Step (Requirement 4.2) and never calls `page.mouse`, `page.click`, or any non-Space key (Requirement 4.3). Stops and returns `ok: false` once Scan_Budget steps pass without the target becoming active and pressed (Requirement 4.5); a press attempted when the highlight has already moved on (a miss) costs one cycle and the loop retries (Requirement 4.7), matching the switch-access workspace rule.
- Replaying a Path is `switchSelectAction` called once per id in the Path, in order, against one fresh page (Requirement 3.4).

### `kit/haunt-check/kit-runner.ts`

- Orchestrates: fresh page → read start `KitState` → BFS loop using `kit-search.ts` helpers and `switchSelectAction` → for each action in each visited State, fresh page + Path replay + `switchSelectAction(actionId)` + read `snapshot()`/`screen`, plus a second fresh page running the Oracle_Run (`page.evaluate(() => window.__knock.run(id))` after replaying only navigation Path steps with `run`, since the Oracle_Run itself never uses Switch_Select for the final step, per Requirement 5.2) → compare via `classify.ts` → accumulate `Operation` and `Trap` records for `report.ts`.

### `kit/haunt-check/discover.ts`

```ts
export type DiscoveredOp = { id: string; selector: string; kind: 'click' | 'drag' | 'pointer' | 'hover' | 'slider' | 'keys' };
export function discoverOperations(page: Page): Promise<DiscoveredOp[]>;
```

- Opens a CDP session (`page.context().newCDPSession(page)`), calls `DOMDebugger.getEventListeners` for every visible element and every ancestor up to `document`/`window` (Requirement 7.1, 7.2), attributes ancestor-found listeners to visible descendants (Requirement 7.3), and flags `draggable=true`, `<canvas>` with pointer listeners, `[role=slider]`, and mouseenter/mouseover listeners (Requirement 7.4). Assigns a stable `id` (selector-derived) and CSS `selector` to each (Requirement 7.5).

### `kit/haunt-check/runs.ts`

```ts
export function pointerRun(page: Page, op: DiscoveredOp): Promise<StateDigest>;
export function switchRun(page: Page, op: DiscoveredOp): Promise<{ digest: StateDigest; switchPath: { selector: string; key: string }[] }>;
export function tabCycleCheck(page: Page): Promise<Trap | null>;
```

- `pointerRun` performs click, HTML5 drag (`dragstart`/`dragover`/`drop` dispatch plus mouse down/move/up for non-HTML5-drag cases), `pointerdown` on canvas cells, or hover, chosen by `op.kind` (Requirement 8.1).
- `switchRun` presses only `Tab` to advance and `Enter` or `Space` to select, recording each step as `{ selector, key }` (Requirement 8.2, 8.3, 8.8).
- `tabCycleCheck` presses Tab up to `focusableCount + 2` times tracking visited elements; if focus revisits an element before every focusable element was seen, returns a `Trap` (Requirement 9.1, 9.2).

### `kit/haunt-check/classify.ts` (pure)

```ts
export type StateDigest = { htmlLength: number; ariaValues: Record<string, string>; classNames: string; text: string };
export function digestsEqual(a: StateDigest, b: StateDigest): boolean;
export type OpClass = 'PASS' | 'FAIL-UNREACHABLE' | 'FAIL-DRAG-ONLY' | 'FAIL-POINTER-ONLY' | 'FAIL-HOVER-ONLY' | 'FAIL-EXTRA-KEYS';
export function classifyKit(switchOk: boolean, matches: boolean): OpClass;
export function classifyPage(kind: DiscoveredOp['kind'], pointerChanged: boolean, switchChanged: boolean, extraKeysChanged: boolean): OpClass;
```

- Pure comparison/decision logic consuming already-computed digests and booleans, so it is fully unit-testable (Requirement 5.3, 5.4, 8.5, 8.6, 8.7).

### `kit/haunt-check/page-runner.ts`

- Orchestrates `discoverOperations`, then for each op runs `pointerRun` and `switchRun` in separate fresh pages, diffs digests via `classify.ts`, and runs `tabCycleCheck` once for the page-level Trap check (Requirement 9).

### `kit/haunt-check/report.ts` (pure)

```ts
export type Report = {
  target: string; mode: 'kit' | 'page'; dwellMs: number; ok: boolean; worstScanSteps: number;
  operations: { id: string; class: OpClass; selector: string; switchPath: { selector: string; key: string }[]; scanSteps: number }[];
  traps: { selector: string; switchPath: { selector: string; key: string }[] }[];
};
export function buildReport(input: {...}): Report;
export function reportPath(target: string): string; // reports/<name>.json
```

- `buildReport` sets `ok = false` when any operation's class is not `PASS` or `traps.length > 0` (Requirement 10.5); otherwise `ok = true` (Requirement 10.6). `reportPath` strips `.html` from a file Target or takes the App_Dir's last path segment (Requirement 10.1).
- Serialization is `JSON.stringify`/`JSON.parse`, matching the round-trip property required by Requirement 10.7.

### `kit/ghost/ghost.js`

- Plain JavaScript, no imports (workspace rule; Requirement 11.5). Exposes `window.knockGhost = { replay(switchPath, selector) { ... } }`, which replays the given `{ selector, key }` steps with visible pauses (e.g. `document.querySelector(selector).focus()` plus a `KeyboardEvent` dispatch) so a headed run visibly shows the failing path. Created only because it does not yet exist in `kit/ghost/`.

### `kit/haunt-check/ghost-replay.ts`

```ts
export function ghostReplayFirstFailure(page: Page, report: Report): Promise<void>;
```

- Injects `kit/ghost/ghost.js` via `page.addScriptTag({ path: ... })`, finds the first non-`PASS` operation, and calls `window.knockGhost.replay(op.switchPath, op.selector)` (Requirement 11.2, 11.3). If every operation is `PASS` and there are no traps, prints a message and skips the replay (Requirement 11.4).

## Data Models

```ts
// Shared across kit and page modes
type SwitchStep = { selector: string; key: string };
type Trap = { selector: string; switchPath: SwitchStep[] };
type OpClass = 'PASS' | 'FAIL-UNREACHABLE' | 'FAIL-DRAG-ONLY' | 'FAIL-POINTER-ONLY' | 'FAIL-HOVER-ONLY' | 'FAIL-EXTRA-KEYS';
type OperationRecord = { id: string; class: OpClass; selector: string; switchPath: SwitchStep[]; scanSteps: number };
type Report = {
  target: string;
  mode: 'kit' | 'page';
  dwellMs: number;
  ok: boolean;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
};
```

`Report` is the single persisted shape (Requirement 10.2), written to `reports/<name>.json`, created on demand (Requirement 10.3). `KitState` (`{ screen, actionIds }`) and `StateDigest` (`{ htmlLength, ariaValues, classNames, text }`) are internal working types that never leave the pure modules that produce `OperationRecord`/`Trap` values.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Report round trip

For any valid `Report` value, serializing it with `JSON.stringify` and parsing the result with `JSON.parse` produces a value deeply equal to the original.

**Validates: Requirements 10.7**

### Property 2: Report ok reflects operations and traps

For any list of `OperationRecord` values and any list of `Trap` values, `buildReport` sets `ok` to `false` if and only if at least one operation's class is not `PASS` or at least one trap is present; otherwise `ok` is `true`.

**Validates: Requirements 10.5, 10.6, 6.3, 9.3**

### Property 3: State key identifies kit states

For any `screen` value and any list of action ids, `stateKey` is invariant under reordering the action ids, and two `KitState` values produce the same key if and only if they have the same `screen` and the same set of action ids.

**Validates: Requirements 3.2**

### Property 4: Report path derivation

For any HTML file path, `reportPath` returns the file's base name with `.html` removed; for any App_Dir path, `reportPath` returns the directory's last path segment.

**Validates: Requirements 10.1**

### Property 5: Trap detection matches backward reachability

For any directed graph of state keys and edges (each edge carrying the Path that produced it) with a designated start key, `findTraps` returns exactly the reachable keys from which the start key cannot be reached by following edges backward, each paired with the Path recorded for that key.

**Validates: Requirements 6.1, 6.2, 9.2**

### Property 6: Classification is a pure function of observed booleans

For any combination of `switchOk`/`matches` (kit mode) or `kind`/`pointerChanged`/`switchChanged`/`extraKeysChanged` (page mode), `classifyKit` and `classifyPage` return the single `OpClass` value dictated by Requirements 5.3–5.4 and 8.5–8.7, and never return `PASS` when any unwanted-event condition in those requirements holds.

**Validates: Requirements 5.3, 5.4, 8.5, 8.6, 8.7**

## Error Handling

- **Missing or unbuilt Target** (Requirement 1.4): `cli.ts` checks file existence before starting the server or browser; prints the missing path and calls `process.exit(2)`.
- **Malformed CLI options** (`args.ts`): returns `{ error }` instead of throwing; `cli.ts` prints the message and exits 2 without touching the network or browser.
- **Scan_Budget exceeded during Switch_Select** (Requirement 4.5): `switch-select.ts` returns `ok: false` rather than throwing, so one unreachable action does not abort the whole run; the action is recorded as `FAIL-UNREACHABLE` and the search/run continues with the next action.
- **Oracle/switch mismatch** (Requirement 5.4): recorded as `FAIL-UNREACHABLE` with both values logged to the console, not thrown.
- **Unexpected Playwright/CDP errors** (page crash, closed browser): caught at the `kit-runner.ts` / `page-runner.ts` call site per operation; the operation is recorded as `FAIL-UNREACHABLE` with the error message in the console line, so one broken operation does not stop the rest of the run.
- **Report write failure** (e.g. `reports/` not creatable): the CLI lets this throw and exit non-zero (code 1), since a report that cannot be written means the run cannot report `ok` meaningfully — this is a developer environment problem, not a page defect.
- **Cleanup**: `server.stop()` and `browser.close()` always run in a `finally` block in `cli.ts`, regardless of which branch above was taken (Requirement 1.6).

## Testing Strategy

**Unit and property tests** (Vitest, no browser, run by `npm test`):

- `args.test.ts` — unit tests for valid/invalid argument combinations.
- `report.test.ts` — Property 1 (round trip) and Property 2 (ok derivation) as fast-check property tests (≥100 runs each), plus unit tests for `reportPath` edge cases (Property 4 can be covered as a property test over generated paths, or as table-driven unit tests if path generation adds no value beyond a handful of shapes — implementers should prefer the property test since file-name shapes vary enough to benefit from generation).
- `kit-search.test.ts` — Property 3 (`stateKey`) and Property 5 (`findTraps`) as fast-check property tests over generated small graphs.
- `classify.test.ts` — Property 6 as a fast-check property test over the small enumerated input domains, plus unit tests naming each Requirement 5.3/5.4/8.5/8.6/8.7 case explicitly for readability.

Each property test is tagged with a comment: `// Feature: haunt-check, Property N: <title>` and configured for a minimum of 100 runs (`fc.assert(fc.property(...), { numRuns: 100 })`), matching the convention already used by `kit/scan-engine.*.test.ts` and `apps/jack/carve.test.ts`.

**Integration tests** (require the real browser; run only via `npm run haunt-check`, not `npm test`):

- Running against `fixtures/g1/kanban.html` must write `reports/kanban.json` and classify the card drag operations as `FAIL-DRAG-ONLY` (Requirement 12.4) — verified by inspecting the written report after the CLI run, not by a Vitest test, because it requires a real Edge instance.
- Running against `apps/jack` after `npm run build` must write `reports/jack.json` (Requirement 12.5) — same verification approach.

This split mirrors Requirement 12.1–12.3: pure logic is unit/property tested without a browser, and the two end-to-end checks are exercised directly through the CLI as part of the final task, not through Vitest.
