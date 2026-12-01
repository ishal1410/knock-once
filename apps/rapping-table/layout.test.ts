import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  chunkLetters,
  LETTER_ROWS,
  PHRASES,
  CONTROLS,
  letterDef,
} from './layout.ts';

describe('layout', () => {
  // Feature: rapping-table, Property 13
  it('Property 13: chunking never exceeds 6 per row and concatenation reproduces input', () => {
    // **Validates: Requirements 1.5, 1.6**
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 1 })), (items) => {
        const rows = chunkLetters(items, 6);
        expect(rows.every((r) => r.length >= 1 && r.length <= 6)).toBe(true);
        expect(rows.flat()).toEqual(items);
      }),
      { numRuns: 100 },
    );
  });

  it('chunks the 27 letters into letters-1..letters-5 of sizes 6,6,6,6,3', () => {
    expect(LETTER_ROWS.map((r) => r.id)).toEqual([
      'letters-1',
      'letters-2',
      'letters-3',
      'letters-4',
      'letters-5',
    ]);
    expect(LETTER_ROWS.map((r) => r.letters.length)).toEqual([6, 6, 6, 6, 3]);
    const chars = LETTER_ROWS.map((r) => r.letters.map((l) => l.char).join(''));
    expect(chars).toEqual(['abcdef', 'ghijkl', 'mnopqr', 'stuvwx', 'yz ']);
  });

  it('labels the space letter "Space"', () => {
    const space = LETTER_ROWS[4].letters[2];
    expect(space.id).toBe('letter-space');
    expect(space.label).toBe('Space');
    expect(letterDef('a')).toEqual({ id: 'letter-a', label: 'A', char: 'a' });
  });

  it('lists phrase ids and texts in order', () => {
    expect(PHRASES.map((p) => p.id)).toEqual([
      'phrase-yes',
      'phrase-no',
      'phrase-pain',
      'phrase-thirsty',
      'phrase-call',
    ]);
    expect(PHRASES.map((p) => p.text)).toEqual([
      'Yes',
      'No',
      'I am in pain',
      "I'm thirsty",
      'Please call someone',
    ]);
  });

  it('lists control ids in order', () => {
    expect(CONTROLS.map((c) => c.id)).toEqual(['speak', 'delete', 'clear']);
  });
});
