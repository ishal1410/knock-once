# Design Document

## Overview

RAPPING TABLE is a one-switch AAC communicator mounted under `apps/rapping-table/`. It is a thin, pure-state application built entirely on top of the existing scan-kit (`kit/registry.ts`, `kit/scan-engine.ts`, `kit/switch.ts`). The app contributes no new input handling and no new scanning logic — it only supplies the rows/items, the state container, and the effects (speak, append, delete, clear) that `mountScanner` calls through each item's `run()`.

The design follows the same split already used by the kit itself and demonstrated in `kit/registry.ts` / `kit/scan-engine.ts`: a pure, DOM-free state module (`sentence.ts`) and speech module (`speech.ts`) that are unit- and property-tested with plain Vitest + fast-check, plus a thin `main.ts` that wires DOM elements, `ScanRow`/`ScanAction` objects, and `mountScanner` together. This mirrors Requirement 9 (state outside the DOM; pure transition functions; speech service injected).

Two static HTML/CSS concerns — color contrast (10.1), pulse visibility (10.2), and the no-scroll 1280×720 layout (10.4) — are visual design requirements with no meaningful "for all inputs" property; they are satisfied by fixed CSS in `index.html`/`main.ts` and are not exercised by automated tests, consistent with the workflow's guidance to skip PBT where it does not apply.

## Architecture

```mermaid
flowchart TB
    subgraph "apps/rapping-table"
        main["main.ts<br/>(DOM wiring, rows/items, run() handlers)"]
        sentence["sentence.ts<br/>(pure: appendChar, deleteChar, clearSentence)"]
        speech["speech.ts<br/>(speak(service, text) -> SpeakResult)"]
        html["index.html<br/>(Text_Bar, Spoken_Banner, row containers, CSS)"]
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
    main --> sentence
    main --> speech
    main -->|"window.speechSynthesis (or undefined)"| speech
```

- **`main.ts`** owns the `AppState` (`{ sentence: string }`), builds the DOM elements for each row/item, builds the `ScanRow[]` structure, and calls `mountScanner({ mode: 'row-column', rows, screen: 'rapping-table', snapshot })`. Each `ScanAction.run` closes over the state and calls into `sentence.ts` / `speech.ts`, then re-renders the Text_Bar / Spoken_Banner from the new state. No `addEventListener` for pointer/mouse/touch/drag, no `draggable`, matching `kit/lint.test.ts`.
- **`sentence.ts`** is pure and DOM-free: `appendChar(sentence, char)`, `deleteChar(sentence)`, `clearSentence(sentence)`. No imports from `main.ts`, no DOM, no speech.
- **`speech.ts`** exports `speak(service: SpeechServiceLike | undefined, text: string): SpeakResult`, where `SpeakResult` tells the caller whether speech happened or the text must be shown in the Spoken_Banner. The browser `speechSynthesis` (or `undefined`) is passed in by `main.ts`, never imported directly by `speech.ts`.
- Letter row layout (chunking the alphabet + space into rows of at most 6) is a small pure helper, `chunkLetters`, colocated in `main.ts` or a tiny `layout.ts`, used to build the five letter rows.

### Module boundaries (Requirement 9.2, 9.3)

| Module | DOM access | Speech access | Exports |
| --- | --- | --- | --- |
| `sentence.ts` | none | none | `appendChar`, `deleteChar`, `clearSentence` |
| `speech.ts` | none | injected parameter only | `speak`, `SpeechServiceLike`, `SpeakResult` |
| `main.ts` | yes | yes (reads `window.speechSynthesis`, passes it to `speech.ts`) | none (entry point) |

All sibling imports use explicit `.ts` extensions (`import { appendChar } from './sentence.ts'`), per Requirement 2.4 and the existing kit convention (`kit/registry.ts` imports `./scan-engine.ts`).

## Components and Interfaces

### `sentence.ts`

```ts
export type Sentence = string;

export function appendChar(sentence: Sentence, char: string): Sentence;
export function deleteChar(sentence: Sentence): Sentence;
export function clearSentence(sentence: Sentence): Sentence;
```

- `appendChar` appends exactly one character (`char` is always a single lowercase letter or `' '`, enforced by the caller mapping `letter-<c>` → `c` and `letter-space` → `' '`).
- `deleteChar` removes the last character, or returns the input unchanged if it is `''`.
- `clearSentence` always returns `''`.

### `speech.ts`

```ts
export type SpeechServiceLike = {
  getVoices(): unknown[];
  speak(utterance: unknown): void;
};

export type SpeakResult =
  | { spoken: true }
  | { spoken: false; bannerText: string };

export function speak(
  service: SpeechServiceLike | undefined,
  utteranceCtor: (new (text: string) => unknown) | undefined,
  text: string,
): SpeakResult;
```

- If `service` is `undefined`, or `utteranceCtor` is `undefined`, or `service.getVoices()` is empty, or `service.speak(...)` throws: returns `{ spoken: false, bannerText: text }` and never throws.
- Otherwise constructs `new utteranceCtor(text)` and calls `service.speak(utterance)` exactly once, returning `{ spoken: true }`.
- Never calls `service.cancel` — no such call exists in this module.
- `main.ts` passes `window.speechSynthesis` and `window.SpeechSynthesisUtterance` (both possibly `undefined`) as the injected parameters, satisfying Requirement 9.3 and allowing tests to supply fakes (mirroring the fake-dom pattern already used for `kit/registry.test.ts`, but here a plain fake object — no DOM needed).

### `main.ts`

- `AppState = { sentence: string }`, held in a closure variable, not in the DOM (Requirement 9.1).
- `render(state)` updates:
  - Text_Bar element: `textContent = state.sentence`; sets `data-empty` to `"true"` iff `state.sentence === ''`, else removes it (or sets `"false"`).
  - Spoken_Banner element: on each speak attempt, if `spoken: false`, set `textContent = bannerText`, `hidden = false`, `dataset.spoken = 'true'`; if `spoken: true`, clear `textContent`, set `hidden = true`, `dataset.spoken = 'false'`. At startup the banner starts hidden/empty (`data-spoken="false"`).
- Row/item construction:
  - `phrases` row: 5 `ScanAction`s with fixed ids/labels/text from Requirement 1.3, each `run()` calls `speech.speak(...)` with the fixed phrase text and re-renders the banner; sentence is untouched.
  - `controls` row: `speak` (speaks current sentence if it has a non-space character), `delete` (pure transition + re-render, no speech call), `clear` (pure transition + re-render, no speech call).
  - Letter rows `letters-1`..`letters-5`: built by chunking `['a', ..., 'z', ' ']` (27 entries) into groups of at most 6, producing 5 rows (6,6,6,6,3). Each item's `run()` calls `appendChar` and re-renders; label is the uppercase letter or `"Space"`; id is `letter-<c>` or `letter-space`.
- `mountScanner({ mode: 'row-column', rows, screen: 'rapping-table', snapshot: () => ({ sentence: state.sentence }) })`.
- Unknown-id passthrough (Requirement 9.4): `main.ts` never wraps `run(id)`/registers a catch-all; the Knock_API's `run` already throws `unknown action id: ${id}` directly from `kit/registry.ts` for ids not present in `actionsById`, so no additional code is needed — verified by a thin test calling `window.__knock.run('nope')` and expecting it to throw.

## Data Models

```ts
// Internal application state (outside the DOM)
type AppState = {
  sentence: string; // Requirement 4: built from Letter_Items, '' initially
};

// Returned by window.__knock.snapshot()
type Snapshot = {
  sentence: string;
};
```

`Snapshot` has exactly one property, `sentence`, matching Requirement 4.7. `AppState` and `Snapshot` are structurally identical by design (snapshot is a direct projection of state), so no translation logic beyond `{ sentence: state.sentence }` is needed, keeping the invariant "render reflects state" trivially true by construction rather than by incidental code.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Append adds exactly one character

For all sentences `s` and all characters `c` in `a`–`z` or `' '`, `appendChar(s, c)` equals `s + c`.

**Validates: Requirements 4.1, 4.2**

### Property 2: Appending then deleting is a round trip

For all sentences `s` and all characters `c` in `a`–`z` or `' '`, `deleteChar(appendChar(s, c))` equals `s`.

**Validates: Requirements 6.5**

### Property 3: Delete removes the last character, or is a no-op on empty

For all sentences `s`, `deleteChar(s)` equals `s` with its last character removed when `s` is non-empty, and equals `''` when `s` is `''`.

**Validates: Requirements 6.1, 6.2**

### Property 4: Clear is constant and idempotent

For all sentences `s`, `clearSentence(s)` equals `''`, and `clearSentence(clearSentence(s))` equals `clearSentence(s)`.

**Validates: Requirements 6.3, 6.6**

### Property 5: A sequence of appends has length equal to the number of appends

For all sequences of `n` letter/space characters applied in order via `appendChar` starting from `''`, the resulting sentence has length `n`.

**Validates: Requirements 9.6**

### Property 6: Render, snapshot, and state agree after any sequence of edits

For all sequences of append/delete/clear operations applied to an initial empty sentence, the Text_Bar's displayed text, the value returned by `snapshot().sentence`, and the internal sentence are all equal, and the displayed text preserves every space character exactly (no trimming or collapsing), and `data-empty` is `"true"` exactly when the sentence is `''`.

**Validates: Requirements 4.3, 4.5, 4.6, 4.7, 9.5**

### Property 7: Speak is invoked with exact text, and only when speakable

For all sentences `s` and a fake speech service reporting at least one voice, calling the `speak` control: invokes the fake `speak` with an utterance whose text equals `s` exactly once, and leaves `s` unchanged, when `s` contains at least one non-space character; and does not invoke the fake `speak` at all, and leaves `s` unchanged, when `s` is empty or contains only spaces.

**Validates: Requirements 3.2, 5.1, 5.2, 5.3**

### Property 8: Successful speech clears the banner and never cancels

For all non-space-only texts and a fake service reporting at least one voice, after speaking: the banner ends up empty/hidden with `data-spoken="false"`, and the fake service's `cancel` (if present on the fake) is never called, across any sequence of two or more consecutive speak operations.

**Validates: Requirements 7.3, 7.4**

### Property 9: Speech falls back to the banner under every failure mode

For all text strings and each of: an undefined speech service, an undefined utterance constructor, a service whose `getVoices()` returns an empty list, and a service whose `speak` throws — calling `speech.speak(...)` never throws, returns `{ spoken: false, bannerText: text }`, and (per `main.ts` wiring) results in the Spoken_Banner showing exactly that text with `data-spoken="true"` and not hidden, at a font size fixed in CSS.

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.6**

### Property 10: A later banner message replaces the earlier one

For all pairs of texts `(first, second)` shown via the fallback path one after another, the Spoken_Banner's final text equals `second`, not a concatenation of both.

**Validates: Requirements 8.5**

### Property 11: Delete and clear never speak

For all sentences `s`, selecting `delete` or `clear` never invokes the fake speech service's `speak`.

**Validates: Requirements 6.4**

### Property 12: Phrase selection never changes the sentence

For all sentences `s` and all five phrase ids, selecting that phrase leaves the sentence equal to `s`.

**Validates: Requirements 3.2**

### Property 13: Letter-row chunking never exceeds 6 items per row

For all alphabets (sequences of single-character tokens) of any length, chunking them into rows of at most 6 produces rows that each have at most 6 items, and concatenating the rows' items in order reproduces the original sequence exactly.

**Validates: Requirements 1.5, 1.6**

### Reflection on Property Redundancy

The initial pass over the acceptance criteria produced several properties that either restated each other or were strict subsets of a more general statement:

- 4.3 ("sentence change shown in Text_Bar"), 4.6 ("spaces preserved"), 4.7 ("snapshot shape"), and 9.5 ("render/snapshot agree after any sequence") are all facets of one invariant — the displayed text, the snapshot, and the internal state are always the same string. These were merged into **Property 6**.
- 4.1 and 4.2 are the same `appendChar` behavior with `char` ranging over `a`–`z` or `' '`; merged into **Property 1** by having the generator include the space character.
- 6.1 and 6.2 are the non-empty and empty branches of the same `deleteChar` function; merged into **Property 3** with a generator that includes the empty string.
- 6.3 and 6.6 are the base case and the idempotence restatement of `clearSentence`; merged into **Property 4**.
- 5.1, 5.2, 5.3, and 3.2 (sentence unchanged by `speak`) are all outcomes of one `speak`-control behavior branching only on whether the sentence has a non-space character; 5.1–5.3 merged into **Property 7**, with 3.2's "leave sentence unchanged" clause folded in since it is the same assertion already needed for the phrase case (kept distinct as **Property 12** because phrases use fixed text, not the mutable sentence, and exercise a different code path in `main.ts`).
- 8.1, 8.2, 8.3 are three failure modes of the same fallback behavior in `speech.ts`; merged into **Property 9**, generating over all four failure conditions (including the zero-voices case from 8.2) plus arbitrary text.
- 8.4's `data-spoken`/attribute half and 8.6 are complementary (has-text vs. no-text) halves of one attribute invariant; the has-text half is folded into **Property 9**'s assertion and the no-text half is the initial/cleared state already covered by **Property 6**'s `data-empty`-style reasoning for the banner, stated explicitly in Property 9's validates list via 8.6.
- 7.1 and 7.3 are both observable effects of one successful-speech code path (exact call shape, and banner clears); kept as two properties (**Property 7** covers the call shape via the "invoked with exact text" clause reused from 5.1, and **Property 8** covers the banner/no-cancel side) since they test different observables (speech call vs. banner/cancel state) and both are cheap to state independently without duplicating generators.

No property was dropped outright; every testable acceptance criterion maps onto exactly one of Properties 1–13 above.

## Error Handling

- **Unknown action id**: `main.ts` performs no validation of its own; `window.__knock.run(id)` for an id outside the 35 registered actions throws the kit's existing `Error('unknown action id: ' + id)` from `kit/registry.ts` unmodified (Requirement 9.4). Verified by an example test, not a property, since the kit's own property test (`kit/registry.test.ts`) already proves this generally for the registry.
- **Speech failures**: `speech.ts` treats "cannot speak" as data, not an exception — any of (`speechSynthesis` undefined, `SpeechSynthesisUtterance` undefined, zero voices, `speak()` throwing) is caught internally and converted into `{ spoken: false, bannerText }`. No error is ever allowed to escape `speech.ts` to `main.ts` (Requirement 8.1, 8.3).
- **Empty/whitespace-only speak**: Not an error — `speak`-control detects "no non-space character" before calling `speech.speak`, so the Speech_Service is simply not invoked and the banner is untouched (Requirement 5.3). This is a normal branch, not a caught exception.
- **Letter chunking**: `chunkLetters` is a total pure function over any input length; it never throws and never produces a row with more than 6 items, including the edge case of the trailing partial chunk of 3 (`y`, `z`, `letter-space`).

## Testing Strategy

**Unit tests** (Vitest, run via `npm test`, no watch mode) cover concrete examples and structural facts that don't vary meaningfully with input, following the existing split between unit and property tests used in `kit/registry.test.ts`:

- Row/registration structure: row order (`phrases`, `controls`, `letters-1`..`letters-5`), fixed phrase/control ids and labels and order (Requirements 1.1–1.4), the full 35-id unique action list (Requirement 1.7), `letter-space` label is exactly `"Space"` (Requirement 1.8).
- `mountScanner` call site: `screen: 'rapping-table'` and a working `snapshot` function are passed (Requirement 2.5).
- The five fixed phrase texts spoken exactly as specified (Requirement 3.1), using a fake speech service.
- Unknown-id passthrough: `window.__knock.run('nope')` throws (Requirement 9.4).
- CSS/style facts that are not meaningfully "for all inputs" (Text_Bar ≥ 6vh, Items ≥ 3vh, Spoken_Banner ≥ 8vh, active-element contrast ≥ 3:1): checked by reading the computed/declared style values in `index.html`'s stylesheet rather than by property tests, since these are fixed values, not functions of input.
- `kit/lint.test.ts` already scans all of `apps/` recursively, so no new lint test is needed — rapping-table's absence of pointer/mouse/touch/drag handlers and `draggable` is covered automatically once the files exist (Requirement 2.2).

**Property tests** (Vitest + `fast-check`, already a devDependency — no new dependency added, per Requirement 11.5) implement each of Properties 1–13 above as a single property-based test per property, each run with a minimum of 100 iterations (`{ numRuns: 100 }`, matching the existing pattern in `kit/registry.test.ts`) and each tagged in a comment immediately above the `it(...)` block:

```ts
// Feature: rapping-table, Property 1: For all sentences s and all characters c in a-z or ' ', appendChar(s, c) equals s + c.
it('Property 1: append adds exactly one character', () => {
  fc.assert(
    fc.property(sentenceArb, letterOrSpaceArb, (s, c) => {
      expect(appendChar(s, c)).toBe(s + c);
    }),
    { numRuns: 100 },
  );
});
```

Generators needed:
- `sentenceArb`: `fc.stringOf(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz '.split('')))` — sentences built only from characters the app can actually produce.
- `letterOrSpaceArb`: `fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz '.split(''))`.
- `actionSeqArb` (for Properties 5, 6): a sequence of tagged operations `{ append: char } | 'delete' | 'clear'` via `fc.array(fc.oneof(...))`, reduced left-to-right starting from `''` using the real `sentence.ts` functions to build the "expected" trace that Property 6 also checks render/snapshot against.
- A fake `SpeechServiceLike` built per test (object literal with `getVoices`/`speak`/optionally `cancel` as `vi.fn()`), and for Property 9, four variants: `service: undefined`, `utteranceCtor: undefined`, `getVoices: () => []`, `speak: () => { throw new Error('x') }`.

Property tests exercise `sentence.ts` and `speech.ts` directly wherever possible (pure, DOM-free, fast), and exercise `main.ts`'s wiring (Properties 6, 11, 12, and the banner/attribute assertions in Property 9) through the same `installFakeDom` fixture already used by `kit/registry.test.ts`, calling into the mounted app via `window.__knock.run(id)` and reading `window.__knock.snapshot()` plus the DOM attributes set on the Text_Bar/Spoken_Banner elements.

All new test and source files import sibling modules with explicit `.ts` extensions, matching the repository-wide convention, and no new runtime or dev dependency is introduced (`fast-check`, `vitest`, `vite`, `typescript` already cover every testing and build need per `package.json`).
