import { describe, expect, it, vi } from 'vitest';
import * as fc from 'fast-check';
import { bindSwitch } from './switch.ts';

type Listener = (e: any) => void;

/** Fake event target: records listeners per event type and can dispatch to them. */
export function makeFakeTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    listeners,
    addEventListener(type: string, l: Listener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(l);
    },
    removeEventListener(type: string, l: Listener) {
      listeners.get(type)?.delete(l);
    },
    dispatch(type: string, event: unknown) {
      for (const l of [...(listeners.get(type) ?? [])]) l(event);
    },
  };
}

const SWITCH_KEYS = new Set([' ', 'Space', 'Enter']);

describe('switch', () => {
  // Feature: scan-kit, Property 19: Non-switch keys never produce a press
  it('Property 19: non-switch keys never produce a press. Validates: Requirements 9.2', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            key: fc.oneof(fc.string(), fc.constantFrom('a', 'ArrowDown', 'Tab', 'Escape', 'space', 'enter', 'Shift')),
            repeat: fc.boolean(),
          }).filter((e) => !SWITCH_KEYS.has(e.key)),
          { maxLength: 20 },
        ),
        (events) => {
          const target = makeFakeTarget();
          const onPress = vi.fn();
          bindSwitch(target, onPress, () => 0);
          const spies = events.map((e) => {
            const preventDefault = vi.fn();
            target.dispatch('keydown', { ...e, preventDefault });
            return preventDefault;
          });
          expect(onPress).not.toHaveBeenCalled();
          for (const s of spies) expect(s).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: scan-kit, Property 20: Held switch key emits exactly one press
  it('Property 20: held switch key emits exactly one press. Validates: Requirements 6.1, 6.2, 6.4, 9.1, 9.3', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(' ', 'Space', 'Enter'),
        fc.integer({ min: 0, max: 30 }),
        (key, repeats) => {
          const target = makeFakeTarget();
          const onPress = vi.fn();
          bindSwitch(target, onPress, () => 0);
          const spies: Array<ReturnType<typeof vi.fn>> = [];
          for (let i = 0; i <= repeats; i++) {
            const preventDefault = vi.fn();
            spies.push(preventDefault);
            target.dispatch('keydown', { key, repeat: i > 0, preventDefault });
          }
          expect(onPress).toHaveBeenCalledTimes(1);
          for (const s of spies) expect(s).toHaveBeenCalledTimes(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: scan-kit, Property 21: Released-and-pressed-again emits one press per press
  it('Property 21: released-and-pressed-again emits one press per press. Validates: Requirements 6.5', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(' ', 'Space', 'Enter'), { maxLength: 30 }),
        (keys) => {
          const target = makeFakeTarget();
          const onPress = vi.fn();
          let t = 0;
          bindSwitch(target, onPress, () => t++);
          for (const key of keys) {
            target.dispatch('keydown', { key, repeat: false, preventDefault: vi.fn() });
          }
          expect(onPress).toHaveBeenCalledTimes(keys.length);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: scan-kit, Property 22: Stopped switch emits nothing
  it('Property 22: stopped switch emits nothing. Validates: Requirements 9.4', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(' ', 'Space', 'Enter'), { maxLength: 30 }),
        (keys) => {
          const target = makeFakeTarget();
          const onPress = vi.fn();
          const stop = bindSwitch(target, onPress, () => 0);
          stop();
          const spies = keys.map((key) => {
            const preventDefault = vi.fn();
            target.dispatch('keydown', { key, repeat: false, preventDefault });
            return preventDefault;
          });
          expect(onPress).not.toHaveBeenCalled();
          for (const s of spies) expect(s).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 100 },
    );
  });

  // Requirements 9.1, 9.5
  describe('unit', () => {
    it('Enter keydown emits one press and prevents default', () => {
      const target = makeFakeTarget();
      const onPress = vi.fn();
      bindSwitch(target, onPress, () => 42);
      const preventDefault = vi.fn();
      target.dispatch('keydown', { key: 'Enter', repeat: false, preventDefault });
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledWith({ now: 42 });
      expect(preventDefault).toHaveBeenCalledTimes(1);
    });

    it('keyup, mousedown, touchstart and pointerdown produce no press', () => {
      const target = makeFakeTarget();
      const onPress = vi.fn();
      bindSwitch(target, onPress, () => 0);
      for (const type of ['keyup', 'mousedown', 'touchstart', 'pointerdown']) {
        const preventDefault = vi.fn();
        target.dispatch(type, { key: 'Enter', repeat: false, preventDefault });
        expect(preventDefault).not.toHaveBeenCalled();
      }
      expect(onPress).not.toHaveBeenCalled();
    });

    it('registers only a keydown listener', () => {
      const target = makeFakeTarget();
      bindSwitch(target, vi.fn(), () => 0);
      const types = [...target.listeners.entries()]
        .filter(([, set]) => set.size > 0)
        .map(([type]) => type);
      expect(types).toEqual(['keydown']);
      expect(target.listeners.get('keydown')!.size).toBe(1);
    });
  });
});
