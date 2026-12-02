import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyKit, classifyPage, digestsEqual, isPointerOnlyStatic } from './classify.ts';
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
            expect(got).toBe(!pointerChanged && !switchChanged ? 'INCONCLUSIVE' : 'PASS');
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
  it('navigation exit: PASS when the switch activated the action and the page navigated, whatever the oracle says', () => {
    expect(classifyKit(true, false, true)).toBe('PASS');
    expect(classifyKit(true, true, true)).toBe('PASS');
  });
  it('navigation exit: a failed selection stays FAIL-UNREACHABLE even if the page navigated', () => {
    expect(classifyKit(false, false, true)).toBe('FAIL-UNREACHABLE');
  });
});

describe('classifyPage', () => {
  it('8.5: PASS when pointer and switch agree', () => {
    expect(classifyPage('click', true, true, false)).toBe('PASS');
  });
  it('W1: no effect in either run is INCONCLUSIVE, not PASS', () => {
    expect(classifyPage('click', false, false, false)).toBe('INCONCLUSIVE');
    expect(classifyPage('pointer', false, false, false)).toBe('INCONCLUSIVE');
  });
  it('W1: static pointer-only turns an inconclusive run into FAIL-POINTER-ONLY', () => {
    expect(classifyPage('pointer', false, false, false, true)).toBe('FAIL-POINTER-ONLY');
  });
  it('W1: static pointer-only does not override an observed switch effect', () => {
    expect(classifyPage('pointer', false, true, false, true)).toBe('PASS');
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

describe('isPointerOnlyStatic', () => {
  it('canvas with only pointerdown is pointer-only', () => {
    expect(isPointerOnlyStatic(['pointerdown'], false)).toBe(true);
  });
  it('a key listener on the element or an ancestor clears it', () => {
    expect(isPointerOnlyStatic(['pointerdown', 'keydown'], false)).toBe(false);
  });
  it('natively keyboard-operable elements are never pointer-only', () => {
    expect(isPointerOnlyStatic(['click'], true)).toBe(false);
  });
  it('no pointer-type listener means nothing to flag', () => {
    expect(isPointerOnlyStatic([], false)).toBe(false);
    expect(isPointerOnlyStatic(['focus'], false)).toBe(false);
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
