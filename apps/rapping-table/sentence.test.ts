import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { appendChar, deleteChar, clearSentence } from './sentence.ts';

const letter = fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz '.split(''));
const sentence = fc.string({ unit: letter, maxLength: 60 });

describe('sentence properties', () => {
  // Feature: rapping-table, Property 1: Append adds exactly one character
  it('Property 1: append adds exactly one character', () => {
    // **Validates: Requirements 4.1, 4.2**
    fc.assert(
      fc.property(sentence, letter, (s, c) => {
        const r = appendChar(s, c);
        expect(r.length).toBe(s.length + 1);
        expect(r.startsWith(s)).toBe(true);
        expect(r.endsWith(c)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: rapping-table, Property 2: Appending then deleting is a round trip
  it('Property 2: append then delete is a round trip', () => {
    // **Validates: Requirements 6.5**
    fc.assert(
      fc.property(sentence, letter, (s, c) => {
        expect(deleteChar(appendChar(s, c))).toBe(s);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: rapping-table, Property 3: Delete removes last character, no-op on empty
  it('Property 3: delete removes the last character or is a no-op on empty', () => {
    // **Validates: Requirements 6.1, 6.2**
    fc.assert(
      fc.property(sentence, (s) => {
        expect(deleteChar(s)).toBe(s === '' ? '' : s.slice(0, -1));
      }),
      { numRuns: 100 },
    );
  });

  // Feature: rapping-table, Property 4: Clear is constant and idempotent
  it('Property 4: clear is constant and idempotent', () => {
    // **Validates: Requirements 6.3, 6.6**
    fc.assert(
      fc.property(sentence, (s) => {
        expect(clearSentence(s)).toBe('');
        expect(clearSentence(clearSentence(s))).toBe('');
      }),
      { numRuns: 100 },
    );
  });

  // Feature: rapping-table, Property 5: Sequence of appends has length equal to append count
  it('Property 5: n appends from empty yields length n', () => {
    // **Validates: Requirements 9.6**
    fc.assert(
      fc.property(fc.array(letter, { maxLength: 60 }), (chars) => {
        const r = chars.reduce((acc, c) => appendChar(acc, c), '');
        expect(r.length).toBe(chars.length);
        expect(r).toBe(chars.join(''));
      }),
      { numRuns: 100 },
    );
  });
});
