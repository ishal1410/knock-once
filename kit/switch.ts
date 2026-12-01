export type Press = { now: number };

export type KeyLike = { key: string; repeat?: boolean; preventDefault: () => void };

export type SwitchTarget = {
  addEventListener: (type: string, listener: (e: any) => void) => void;
  removeEventListener: (type: string, listener: (e: any) => void) => void;
};

const SWITCH_KEYS = new Set([' ', 'Space', 'Enter']);

/**
 * Turns keydown of Space or Enter into one Press. Returns a stop function
 * that removes the single keydown listener.
 */
export function bindSwitch(
  target: SwitchTarget,
  onPress: (p: Press) => void,
  // Monotonic: a system clock change must not freeze presses.
  clock: () => number = () => performance.now()
): () => void {
  const listener = (e: KeyLike): void => {
    if (!SWITCH_KEYS.has(e.key)) return;
    e.preventDefault();
    if (e.repeat) return;
    onPress({ now: clock() });
  };
  target.addEventListener('keydown', listener);
  return () => {
    target.removeEventListener('keydown', listener);
  };
}
