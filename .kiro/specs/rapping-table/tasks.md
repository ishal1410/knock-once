# Implementation Plan: RAPPING TABLE

## Overview

Implement the one-switch communicator in `apps/rapping-table/` as TypeScript on top of the existing scan-kit. The work is split into pure modules (`sentence.ts`, `speech.ts`, `layout.ts`), a DOM wiring module (`app.ts`, called by the entry `main.ts`) and static markup/CSS (`index.html`). Tests use Vitest and fast-check (already installed) and the existing `kit/test/fake-dom.ts` fixture. Sibling imports use explicit `.ts` extensions. No new dependency is added. Every task, including tests, is required.

`app.ts` exports `mountRappingTable(deps)` so tests can inject a fake document and fake speech objects. `main.ts` only passes `window` values into it. This keeps the design's module boundaries: pure modules have no DOM, and `main.ts` stays a thin entry point.

## Tasks

- [x] 1. Pure sentence and speech modules
  - [x] 1.1 Create `apps/rapping-table/sentence.ts`
    - Export `Sentence`, `appendChar`, `deleteChar`, `clearSentence` as pure functions with no DOM or speech access
    - `deleteChar('')` returns `''`
    - _Requirements: 4.1, 4.2, 6.1, 6.2, 6.3, 9.2_

  - [x] 1.2 Create `apps/rapping-table/speech.ts`
    - Export `SpeechServiceLike`, `SpeakResult`, and `speak(service, utteranceCtor, text)`
    - Return `{ spoken: false, bannerText: text }` and never throw when the service or constructor is undefined, `getVoices()` is empty, or `speak` throws
    - Otherwise call `service.speak(new utteranceCtor(text))` exactly once and return `{ spoken: true }`
    - Never call `cancel`
    - _Requirements: 7.1, 7.2, 7.4, 8.1, 8.2, 8.3, 9.3_

  - [x] 1.3 Write property tests for `sentence.ts` in `apps/rapping-table/sentence.test.ts`
    - **Property 1: Append adds exactly one character**
    - **Validates: Requirements 4.1, 4.2**
    - **Property 2: Appending then deleting is a round trip**
    - **Validates: Requirements 6.5**
    - **Property 3: Delete removes the last character, or is a no-op on empty**
    - **Validates: Requirements 6.1, 6.2**
    - **Property 4: Clear is constant and idempotent**
    - **Validates: Requirements 6.3, 6.6**
    - **Property 5: A sequence of appends has length equal to the number of appends**
    - **Validates: Requirements 9.6**
    - Each property is its own `it(...)` with `{ numRuns: 100 }` and a `// Feature: rapping-table, Property N` comment

  - [x] 1.4 Write property tests for `speech.ts` in `apps/rapping-table/speech.test.ts`
    - **Property 9 (module part): Speech falls back under every failure mode**
    - Cover undefined service, undefined constructor, empty voices, and a throwing `speak`: never throws and returns `{ spoken: false, bannerText: text }`
    - **Validates: Requirements 8.1, 8.2, 8.3**
    - Add a unit test that with one voice, `speak` is called exactly once with an utterance holding the exact text, and `cancel` is never called
    - **Validates: Requirements 7.1, 7.2, 7.4**

- [x] 2. Row layout
  - [x] 2.1 Create `apps/rapping-table/layout.ts`
    - Export a pure `chunkLetters(items, max = 6)` that is total and preserves order
    - Export the `LETTERS` list (`a`–`z` then space) and phrase/control definitions (ids, labels, texts) used by `app.ts`
    - _Requirements: 1.3, 1.4, 1.5, 1.6, 1.8_

  - [x] 2.2 Write property test and unit tests for the layout in `apps/rapping-table/layout.test.ts`
    - **Property 13: Letter-row chunking never exceeds 6 items per row**
    - **Validates: Requirements 1.5, 1.6**
    - Unit tests: the 27 letters chunk into rows `letters-1`..`letters-5` of sizes 6,6,6,6,3 with the contents given in the requirements; `letter-space` label is `"Space"`
    - _Requirements: 1.5, 1.6, 1.8_

- [x] 3. Markup, styling, and app wiring
  - [x] 3.1 Rewrite `apps/rapping-table/index.html`
    - Add the Text_Bar (font size at least 6vh, `data-empty`), the Spoken_Banner (`hidden`, `data-spoken="false"`, font size at least 8vh), and a container for the rows
    - CSS: items at least 3vh text; `[data-scan-active="true"]` highlight with at least 3:1 contrast against the unhighlighted style; a visible `[data-scan-pulse="true"]` style; all 8 rows plus both bars fit 1280x720 with no page scroll
    - Load `main.ts` as a module
    - _Requirements: 4.4, 4.5, 8.4, 8.6, 10.1, 10.2, 10.3, 10.4_

  - [x] 3.2 Create `apps/rapping-table/app.ts` with `mountRappingTable(deps)`
    - Hold `{ sentence }` in a closure variable; `render` sets Text_Bar `textContent` and `data-empty` (placeholder text when empty, spaces preserved) and the Spoken_Banner text, `hidden`, and `data-spoken`
    - Build elements and `ScanRow[]` in the order `phrases`, `controls`, `letters-1`..`letters-5` using `layout.ts`
    - Phrase items speak their fixed text and leave the sentence unchanged; `speak` speaks the sentence only when it has a non-space character; `delete` and `clear` use `sentence.ts` and never speak; letter items call `appendChar`
    - Show later banner text by replacing the earlier text; clear the banner after a successful speak
    - Call `mountScanner({ mode: 'row-column', rows, screen: 'rapping-table', snapshot: () => ({ sentence }) })`
    - Register every selectable element through the registry; add no pointer, mouse, touch, or drag listener and no `draggable`
    - Do not wrap `run(id)`, so unknown ids throw the kit error
    - _Requirements: 1.1, 1.2, 1.7, 2.1, 2.3, 2.5, 2.7, 3.1, 3.2, 3.3, 4.3, 4.6, 4.7, 5.1, 5.2, 5.3, 6.4, 7.3, 8.5, 9.1, 9.4_

  - [x] 3.3 Replace `apps/rapping-table/main.ts` with the thin entry point
    - Import `mountRappingTable` from `./app.ts` and call it with `document`, `window.speechSynthesis`, and `window.SpeechSynthesisUtterance` (each possibly undefined)
    - _Requirements: 2.4, 2.6, 9.3_

- [x] 4. Wiring tests
  - [x] 4.1 Write structure and API unit tests in `apps/rapping-table/app.test.ts`
    - Use `kit/test/fake-dom.ts` and a fake speech service
    - Row order and ids, fixed phrase and control ids, labels and order, 35 unique action ids, non-empty labels, `screen === 'rapping-table'`, `mode: 'row-column'`
    - Five phrase texts spoken exactly; `run('nope')` throws; `snapshot()` has exactly the key `sentence`; `run(id)` for a phrase matches the effect of selection
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.7, 1.8, 2.5, 3.1, 3.3, 4.7, 9.4_

  - [x] 4.2 Write property test for render, snapshot, and state agreement in `apps/rapping-table/app.test.ts`
    - **Property 6: Render, snapshot, and state agree after any sequence of edits**
    - Generate sequences of append, delete, and clear via `window.__knock.run`; assert the Text_Bar text, `snapshot().sentence`, and the expected trace are equal, spaces are preserved, and `data-empty` is `"true"` exactly when empty
    - **Validates: Requirements 4.3, 4.5, 4.6, 4.7, 9.5**

  - [x] 4.3 Write property tests for speak behaviour in `apps/rapping-table/app.test.ts`
    - **Property 7: Speak is invoked with exact text, and only when speakable**
    - **Validates: Requirements 3.2, 5.1, 5.2, 5.3**
    - **Property 8: Successful speech clears the banner and never cancels**
    - **Validates: Requirements 7.3, 7.4**
    - **Property 11: Delete and clear never speak**
    - **Validates: Requirements 6.4**
    - **Property 12: Phrase selection never changes the sentence**
    - **Validates: Requirements 3.2**

  - [x] 4.4 Write property tests for the banner fallback in `apps/rapping-table/app.test.ts`
    - **Property 9 (wiring part): the Spoken_Banner shows exactly the text with `data-spoken="true"` and not hidden under each failure mode**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.6**
    - **Property 10: A later banner message replaces the earlier one**
    - **Validates: Requirements 8.5**

  - [x] 4.5 Write a stylesheet check in `apps/rapping-table/style.test.ts`
    - Read `index.html` and assert the declared values: Text_Bar at least 6vh, items at least 3vh, banner at least 8vh, and rules present for `data-scan-active` and `data-scan-pulse`
    - Confirm `kit/lint.test.ts` scans `apps/` recursively so the new files are covered, and add no duplicate lint test
    - _Requirements: 2.2, 4.4, 8.4, 10.1, 10.2, 10.3_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Run `npm test`
  - Run `npm test` from the repository root and fix any failure until it exits with code 0, including the existing kit tests and the new Rapping_Table tests
  - _Requirements: 11.1, 11.2, 11.5_

- [x] 7. Run `npm run build`
  - Run `npm run build` from the repository root and fix any failure until it exits with code 0
  - _Requirements: 11.3_

- [-] 8. Commit
  - Run `git add -A`
  - Run `git commit -m "feat: RAPPING TABLE one-switch communicator"`
  - _Requirements: 11.4_

## Notes

- Every task is required, including all test tasks. No task is marked optional.
- Each correctness property from the design has its own test; Property 9 is split between the pure module (1.4) and the wiring (4.4).
- Tasks 6 to 8 must run in order after all earlier tasks.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1", "3.1"] },
    { "id": 1, "tasks": ["1.3", "1.4", "2.2", "3.2", "4.5"] },
    { "id": 2, "tasks": ["3.3", "4.1"] },
    { "id": 3, "tasks": ["4.2"] },
    { "id": 4, "tasks": ["4.3"] },
    { "id": 5, "tasks": ["4.4"] }
  ]
}
```
