import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyKit, classifyPage, digestsEqual } from './classify.ts';
import type { OpKind, StateDigest } from './classify.ts';

const kinds: OpKind[] = ['click', 'drag', 'pointer', 'hover', 'slider', 'keys'];

describe('classify properties', () => {
  // Feature: haunt-check, Property 6: Classification is a pure function of observed booleans
  // **Validates: Requirements 5.3, 5.4, 8.5, 8.6, 8.7**
  it('Property 6: classification follows the requirement rules', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...kinds),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (switchOk, matches, kind, pointerChanged, switchChanged, extraKeysChanged) => {
          expect(classifyKit(switchOk, matches)).toBe(switchOk && matches ? 'PASS' : 'FAIL-UNREACHABLE');

          const got = classifyPage(kind, pointerChanged, switchChanged, extraKeysChanged);
          const pointerGap = pointerChanged && !switchChanged;
          const extraGap = extraKeysChanged && !switchChanged;
          if (!pointerGap && !extraGap) {
            expect(got).toBe('PASS');
          } else {
            expect(got).not.toBe('PASS');
            if (extraGap) expect(got).toBe('FAIL-EXTRA-KEYS');
            else if (kind === 'drag') expect(got).toBe('FAIL-DRAG-ONLY');
            else if (kind === 'hover') expect(got).toBe('FAIL-HOVER-ONLY');
            else expect(got).toBe('FAIL-POINTER-ONLY');
          }
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('classifyKit', () => {
  it('5.3: PASS when switch selected and results match', () => {
    expect(classifyKit(true, true)).toBe('PASS');
  });
  it('5.4: FAIL-UNREACHABLE when results differ', () => {
    expect(classifyKit(true, false)).toBe('FAIL-UNREACHABLE');
  });
  it('5.4: FAIL-UNREACHABLE when selection failed', () => {
    expect(classifyKit(false, true)).toBe('FAIL-UNREACHABLE');
  });
});

describe('classifyPage', () => {
  it('8.5: PASS when pointer and switch agree', () => {
    expect(classifyPage('click', true, true, false)).toBe('PASS');
    expect(classifyPage('click', false, false, false)).toBe('PASS');
  });
  it('8.6: FAIL-DRAG-ONLY for drag', () => {
    expect(classifyPage('drag', true, false, false)).toBe('FAIL-DRAG-ONLY');
  });
  it('8.6: FAIL-POINTER-ONLY for pointer, canvas and other kinds', () => {
    expect(classifyPage('pointer', true, false, false)).toBe('FAIL-POINTER-ONLY');
    expect(classifyPage('click', true, false, false)).toBe('FAIL-POINTER-ONLY');
  });
  it('8.6: FAIL-HOVER-ONLY for hover', () => {
    expect(classifyPage('hover', true, false, false)).toBe('FAIL-HOVER-ONLY');
  });
  it('8.7: FAIL-EXTRA-KEYS when only arrows/Home/End change state', () => {
    expect(classifyPage('slider', false, false, true)).toBe('FAIL-EXTRA-KEYS');
  });
  it('8.7: no extra-keys failure when Tab+Enter also changes state', () => {
    expect(classifyPage('slider', false, true, true)).toBe('PASS');
  });
});

describe('digestsEqual', () => {
  const d: StateDigest = { htmlLength: 5, ariaValues: { a: '1', b: '2' }, classNames: 'x', text: 't' };
  it('ignores aria key order', () => {
    expect(digestsEqual(d, { ...d, ariaValues: { b: '2', a: '1' } })).toBe(true);
  });
  it('detects differences', () => {
    expect(digestsEqual(d, { ...d, text: 'u' })).toBe(false);
    expect(digestsEqual(d, { ...d, ariaValues: { a: '1' } })).toBe(false);
  });
});
