# Requirements Document

## Introduction

RAPPING TABLE (`apps/rapping-table/`) is a one-switch communicator (AAC) for people who can press only one switch. It is governed by `.kiro/steering/switch-access.md` and built only on the scan-kit (`mountScanner`, `ScanAction`, `ScanRow` from `kit/registry.ts`). A press of Space or Enter is the only input. The app scans in `row-column` mode: the first press selects a row, the second selects an item in that row.

The user can speak a ready-made phrase immediately, or spell a sentence letter by letter into a very large text bar and then speak it. If speech is unavailable, the app shows the text in a large "spoken" banner instead.

Rows, in scan order:

| Row id | Items (action id: label) |
| --- | --- |
| `phrases` | `phrase-yes`: "Yes"; `phrase-no`: "No"; `phrase-pain`: "I am in pain"; `phrase-thirsty`: "I'm thirsty"; `phrase-call`: "Please call someone" |
| `controls` | `speak`, `delete`, `clear` |
| letter rows | `letter-a` … `letter-z` and `letter-space`, in alphabetical order with `letter-space` last, at most 6 items per row |
| `nav` | `go-home`: "Home" (returns to the Home page, keeping `location.search`; the Sentence is kept in `sessionStorage['knock.sentence']`) |

Layout of the letter rows: `letters-1` (a to f), `letters-2` (g to l), `letters-3` (m to r), `letters-4` (s to x), `letters-5` (y, z, space).

## Glossary

- **Rapping_Table**: The app in `apps/rapping-table/` (HTML page plus TypeScript).
- **Scan_Registry**: The kit module `kit/registry.ts` that exports `mountScanner`, `ScanAction`, and `ScanRow`.
- **Knock_API**: The object `window.__knock = { screen, active, step, actions(), run(id), snapshot() }` exposed by the Scan_Registry.
- **Press**: One activation of the single switch (keydown of Space or Enter, ignoring repeats), handled by the kit.
- **Row**: A `ScanRow` registered with the Scan_Registry. Its element carries `data-scan-group`.
- **Item**: A `ScanAction` inside a Row. Its element carries `data-scan-action`.
- **Phrase_Item**: An Item in the `phrases` Row.
- **Control_Item**: An Item in the `controls` Row (`speak`, `delete`, `clear`).
- **Letter_Item**: An Item with id `letter-a` to `letter-z` or `letter-space`.
- **Sentence**: The text string built from Letter_Items. Its initial value is the empty string.
- **Text_Bar**: The on-screen element that shows the Sentence in very large type.
- **Speech_Service**: The browser `speechSynthesis` object together with `SpeechSynthesisUtterance`.
- **Voice_Available**: The condition in which `speechSynthesis` exists and `speechSynthesis.getVoices()` returns at least one voice.
- **Spoken_Banner**: The on-screen element that shows, in large type, the text that could not be spoken.
- **Spoken_Text**: The text passed to a speak operation: the Phrase_Item text for a Phrase_Item, or the Sentence for the `speak` Item.
- **App_State**: The JSON object `{ sentence: string }` returned by `snapshot()`.

## Requirements

### Requirement 1: Scan Structure

**User Story:** As a switch user, I want the screen organised into rows I can scan, so that I can reach any phrase, control, or letter with two presses.

#### Acceptance Criteria

1. THE Rapping_Table SHALL mount the Scan_Registry with `mode: 'row-column'`.
2. THE Rapping_Table SHALL register the Rows in this order: `phrases`, `controls`, the letter Rows, then `nav` last. _(Amended in docs/DESIGN.md step 5: `nav` added.)_
3. THE Rapping_Table SHALL register in the `phrases` Row the Items `phrase-yes` ("Yes"), `phrase-no` ("No"), `phrase-pain` ("I am in pain"), `phrase-thirsty` ("I'm thirsty"), and `phrase-call` ("Please call someone"), in that order.
4. THE Rapping_Table SHALL register in the `controls` Row the Items `speak`, `delete`, and `clear`, in that order.
5. THE Rapping_Table SHALL register the Letter_Items `letter-a` to `letter-z` followed by `letter-space`, in that order, across the letter Rows `letters-1` to `letters-5`.
6. THE Rapping_Table SHALL place at most 6 Items in each letter Row.
7. THE Rapping_Table SHALL register every Letter_Item exactly once, so that the Knock_API `actions()` list contains 5 + 3 + 27 + 1 = 36 Items with unique ids (the 1 is `go-home` in the `nav` Row). _(Amended in docs/DESIGN.md step 5: was 35.)_
8. THE Rapping_Table SHALL give each registered Item a non-empty `label` equal to its visible text or, for `letter-space`, the text "Space".

### Requirement 2: Switch-Only Access

**User Story:** As a switch user, I want every function to work from the single switch alone, so that no other device is needed.

#### Acceptance Criteria

1. THE Rapping_Table SHALL make every Phrase_Item, Control_Item, and Letter_Item selectable through Presses alone.
2. THE Rapping_Table SHALL contain no `addEventListener` call for pointer, mouse, touch, or drag events and no `draggable` attribute, as checked by the Scan_Lint test of the scan-kit.
3. THE Rapping_Table SHALL register every selectable element with the Scan_Registry and create no selectable element outside it.
4. THE Rapping_Table SHALL import sibling TypeScript modules with explicit `.ts` extensions.
5. THE Rapping_Table SHALL pass `screen: 'rapping-table'` and a `snapshot` function to `mountScanner`.
6. THE Rapping_Table SHALL leave the `?dwell` and `?refractory` URL parameters to the Scan_Registry, with defaults of 1000 ms and 300 ms.
7. WHEN a Press selects an Item, THE Rapping_Table SHALL complete the Item effect without requiring any further Press.

### Requirement 3: Speak Phrases

**User Story:** As a person who needs help now, I want a selected phrase spoken immediately, so that I can communicate urgent needs in two presses.

#### Acceptance Criteria

1. WHEN a Phrase_Item is selected, THE Rapping_Table SHALL speak the text of that Phrase_Item immediately, with the Spoken_Text exactly "Yes", "No", "I am in pain", "I'm thirsty", or "Please call someone" for `phrase-yes`, `phrase-no`, `phrase-pain`, `phrase-thirsty`, or `phrase-call` respectively.
2. WHEN a Phrase_Item is selected, THE Rapping_Table SHALL leave the Sentence unchanged.
3. WHEN the Knock_API `run(id)` is called with a Phrase_Item id, THE Rapping_Table SHALL produce the same effect as selecting that Item with Presses.

### Requirement 4: Build the Sentence

**User Story:** As a switch user, I want to spell a sentence one letter at a time, so that I can say things the phrases do not cover.

#### Acceptance Criteria

1. WHEN `letter-<c>` is selected for a letter `c` from a to z, THE Rapping_Table SHALL append the lowercase character `c` to the Sentence.
2. WHEN `letter-space` is selected, THE Rapping_Table SHALL append one space character to the Sentence.
3. WHEN the Sentence changes, THE Rapping_Table SHALL show the new Sentence in the Text_Bar.
4. THE Text_Bar SHALL render the Sentence at a font size of at least 6 vh.
5. WHILE the Sentence is empty, THE Text_Bar SHALL show a placeholder prompt text that is distinguishable from Sentence text by a `data-empty="true"` attribute.
6. THE Rapping_Table SHALL preserve space characters in the Text_Bar display, including leading, trailing, and consecutive spaces.
7. WHEN the Knock_API `snapshot()` is called, THE Rapping_Table SHALL return `{ sentence }` where `sentence` equals the current Sentence and no other property is present.

### Requirement 5: Speak the Sentence

**User Story:** As a switch user, I want to have my sentence spoken, so that others hear what I wrote.

#### Acceptance Criteria

1. WHEN `speak` is selected and the Sentence contains at least one non-space character, THE Rapping_Table SHALL speak the Sentence.
2. WHEN `speak` is selected, THE Rapping_Table SHALL leave the Sentence unchanged.
3. IF `speak` is selected and the Sentence is empty or contains only space characters, THEN THE Rapping_Table SHALL not call the Speech_Service and SHALL not change the Spoken_Banner.

### Requirement 6: Delete and Clear

**User Story:** As a switch user, I want to correct mistakes, so that a wrong letter costs little effort.

#### Acceptance Criteria

1. WHEN `delete` is selected and the Sentence is not empty, THE Rapping_Table SHALL remove the last character of the Sentence.
2. IF `delete` is selected and the Sentence is empty, THEN THE Rapping_Table SHALL leave the Sentence empty.
3. WHEN `clear` is selected, THE Rapping_Table SHALL set the Sentence to the empty string.
4. WHEN `delete` or `clear` is selected, THE Rapping_Table SHALL not call the Speech_Service.
5. FOR ALL Sentences `s` and letter Items `l`, appending `l` and then selecting `delete` SHALL produce `s` (round-trip property).
6. FOR ALL Sentences `s`, selecting `clear` twice SHALL produce the same Sentence as selecting `clear` once (idempotence).

### Requirement 7: Speech Output

**User Story:** As a switch user, I want speech to use the browser voice when available, so that the people near me hear it.

#### Acceptance Criteria

1. WHEN Spoken_Text is spoken and Voice_Available holds, THE Rapping_Table SHALL call `speechSynthesis.speak(new SpeechSynthesisUtterance(text))` exactly once with `text` equal to the Spoken_Text.
2. THE Rapping_Table SHALL use no speech mechanism other than `speechSynthesis.speak` with a `SpeechSynthesisUtterance`.
3. WHEN Spoken_Text is spoken and Voice_Available holds, THE Rapping_Table SHALL clear the Spoken_Banner.
4. WHEN a new speak operation starts, THE Rapping_Table SHALL not call `speechSynthesis.cancel`, so that a repeated Press never silences the phrase being spoken.

### Requirement 8: Spoken Banner Fallback

**User Story:** As a switch user on a device without speech, I want my text shown very large, so that people can read what I mean to say.

#### Acceptance Criteria

1. IF Spoken_Text is spoken and `speechSynthesis` is undefined, THEN THE Rapping_Table SHALL show the Spoken_Text in the Spoken_Banner and SHALL not throw an error.
2. IF Spoken_Text is spoken and `speechSynthesis.getVoices()` returns an empty list, THEN THE Rapping_Table SHALL show the Spoken_Text in the Spoken_Banner and SHALL not call `speechSynthesis.speak`.
3. IF `SpeechSynthesisUtterance` is undefined or `speechSynthesis.speak` throws, THEN THE Rapping_Table SHALL show the Spoken_Text in the Spoken_Banner.
4. WHEN the Spoken_Banner shows text, THE Rapping_Table SHALL render the text at a font size of at least 8 vh and set `data-spoken="true"` on the Spoken_Banner.
5. WHEN a later speak operation shows new text in the Spoken_Banner, THE Rapping_Table SHALL replace the previous banner text with the new Spoken_Text.
6. WHILE the Spoken_Banner has no text to show, THE Rapping_Table SHALL hide the Spoken_Banner with `hidden` and set `data-spoken="false"`.

### Requirement 9: State and Rendering

**User Story:** As a tester or developer, I want the app state held outside the DOM, so that the display always follows the state.

#### Acceptance Criteria

1. THE Rapping_Table SHALL hold the Sentence in a state variable outside the DOM and SHALL render the Text_Bar from that state.
2. THE Rapping_Table SHALL implement the Sentence transitions (append, delete, clear) as pure functions in a module that has no DOM and no Speech_Service access.
3. THE Rapping_Table SHALL implement speaking as a function that takes the Speech_Service as an injected parameter, so that tests can supply a fake.
4. WHEN the Knock_API `run(id)` is called with an unknown id, THE Rapping_Table SHALL let the Scan_Registry throw its unknown-action error.
5. FOR ALL sequences of Letter_Item, `delete`, and `clear` selections, THE Rapping_Table SHALL keep the Text_Bar text equal to the Sentence in the `snapshot()` result.
6. FOR ALL sequences of Letter_Item selections of length `n` with no `delete` or `clear`, THE Sentence SHALL have length `n`.

### Requirement 10: Large Targets and Legibility

**User Story:** As a switch user with limited vision or motor control, I want large, high-contrast elements, so that I can follow the highlight easily.

#### Acceptance Criteria

1. THE Rapping_Table SHALL show a visible highlight style for the element with `data-scan-active="true"`, with a contrast ratio of at least 3:1 against the unhighlighted style.
2. THE Rapping_Table SHALL show a visible style for an element with `data-scan-pulse="true"`.
3. THE Rapping_Table SHALL render the Items with a text size of at least 3 vh.
4. THE Rapping_Table SHALL fit the Text_Bar, the Spoken_Banner, and all 8 Rows in one viewport of 1280 by 720 pixels without page scrolling.

### Requirement 11: Delivery Constraints

**User Story:** As the maintainer, I want the app tested, built, and committed in one clean step, so that the repository stays green.

#### Acceptance Criteria

1. THE Rapping_Table SHALL include automated tests for the pure Sentence functions, the speech function with fake Speech_Service objects, the row layout, and the Knock_API snapshot.
2. WHEN `npm test` runs, THE test suite SHALL pass with the Rapping_Table tests included.
3. WHEN `npm run build` runs, THE build SHALL complete with exit code 0.
4. WHEN tests and build pass, THE final task SHALL run `git add -A` and `git commit -m "feat: RAPPING TABLE one-switch communicator"`.
5. THE Rapping_Table SHALL add no new runtime or development dependency without prior approval from the user.
