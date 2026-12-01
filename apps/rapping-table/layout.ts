// Pure layout data for RAPPING TABLE. No DOM, no speech.

/** Split items into consecutive chunks of at most `max` items, preserving order. Total: never throws. */
export function chunkLetters<T>(items: readonly T[], max = 6): T[][] {
  const size = Number.isFinite(max) && max >= 1 ? Math.floor(max) : 6;
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    rows.push(items.slice(i, i + size));
  }
  return rows;
}

/** `a`-`z` then a single space. */
export const LETTERS: readonly string[] = [
  ...'abcdefghijklmnopqrstuvwxyz'.split(''),
  ' ',
];

export type PhraseDef = { id: string; label: string; text: string };
export type ControlDef = { id: 'speak' | 'delete' | 'clear'; label: string };
export type LetterDef = { id: string; label: string; char: string };

export const PHRASES: readonly PhraseDef[] = [
  { id: 'phrase-yes', label: 'Yes', text: 'Yes' },
  { id: 'phrase-no', label: 'No', text: 'No' },
  { id: 'phrase-pain', label: 'I am in pain', text: 'I am in pain' },
  { id: 'phrase-thirsty', label: "I'm thirsty", text: "I'm thirsty" },
  { id: 'phrase-call', label: 'Please call someone', text: 'Please call someone' },
];

export const CONTROLS: readonly ControlDef[] = [
  { id: 'speak', label: 'Speak' },
  { id: 'delete', label: 'Delete' },
  { id: 'clear', label: 'Clear' },
];

export const PHRASES_ROW_ID = 'phrases';
export const CONTROLS_ROW_ID = 'controls';

/** Definition of one letter item: id `letter-<c>` or `letter-space`, label uppercase letter or "Space". */
export function letterDef(char: string): LetterDef {
  return char === ' '
    ? { id: 'letter-space', label: 'Space', char }
    : { id: `letter-${char}`, label: char.toUpperCase(), char };
}

export type LetterRowDef = { id: string; letters: LetterDef[] };

/** Letter rows `letters-1`..`letters-5`, at most 6 items each. */
export const LETTER_ROWS: readonly LetterRowDef[] = chunkLetters(LETTERS, 6).map(
  (chars, i) => ({ id: `letters-${i + 1}`, letters: chars.map(letterDef) }),
);
