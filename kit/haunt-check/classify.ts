export type StateDigest = {
  htmlLength: number;
  ariaValues: Record<string, string>;
  classNames: string;
  text: string;
};

export type OpClass =
  | 'PASS'
  | 'INCONCLUSIVE'
  | 'FAIL-UNREACHABLE'
  | 'FAIL-DRAG-ONLY'
  | 'FAIL-POINTER-ONLY'
  | 'FAIL-HOVER-ONLY'
  | 'FAIL-EXTRA-KEYS';

export type OpKind = 'click' | 'drag' | 'pointer' | 'hover' | 'slider' | 'keys';

export function digestsEqual(a: StateDigest, b: StateDigest): boolean {
  if (a.htmlLength !== b.htmlLength || a.classNames !== b.classNames || a.text !== b.text) return false;
  const ak = Object.keys(a.ariaValues).sort();
  const bk = Object.keys(b.ariaValues).sort();
  if (ak.length !== bk.length) return false;
  return ak.every((k, i) => k === bk[i] && a.ariaValues[k] === b.ariaValues[k]);
}

/** `navigated`: the switch activated the action and the page navigated to another URL (an exit). */
export function classifyKit(switchOk: boolean, matches: boolean, navigated = false): OpClass {
  if (switchOk && navigated) return 'PASS';
  return switchOk && matches ? 'PASS' : 'FAIL-UNREACHABLE';
}

const POINTER_LISTENER_TYPES = new Set([
  'pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove',
  'touchstart', 'touchend', 'touchmove', 'click', 'dblclick',
]);
const KEY_LISTENER_TYPES = new Set(['keydown', 'keyup', 'keypress']);

/**
 * Static rule: an element that is not natively keyboard-operable, has pointer,
 * mouse or touch listeners, and has no key listener on itself, its ancestors,
 * document or window, cannot be operated with the switch.
 * `listenerTypes` is the union of the element's own and inherited listener types.
 */
export function isPointerOnlyStatic(listenerTypes: Iterable<string>, keyboardNative: boolean): boolean {
  if (keyboardNative) return false;
  let pointer = false;
  for (const t of listenerTypes) {
    if (KEY_LISTENER_TYPES.has(t)) return false;
    if (POINTER_LISTENER_TYPES.has(t)) pointer = true;
  }
  return pointer;
}

export function classifyPage(
  kind: OpKind,
  pointerChanged: boolean,
  switchChanged: boolean,
  extraKeysChanged: boolean,
  staticPointerOnly = false,
): OpClass {
  if (extraKeysChanged && !switchChanged) return 'FAIL-EXTRA-KEYS';
  if (pointerChanged && !switchChanged) {
    if (kind === 'drag') return 'FAIL-DRAG-ONLY';
    if (kind === 'hover') return 'FAIL-HOVER-ONLY';
    return 'FAIL-POINTER-ONLY';
  }
  // Neither run changed anything: no proof either way, unless the listeners alone prove pointer-only.
  if (!pointerChanged && !switchChanged) return staticPointerOnly ? 'FAIL-POINTER-ONLY' : 'INCONCLUSIVE';
  return 'PASS';
}
