export type StateDigest = {
  htmlLength: number;
  ariaValues: Record<string, string>;
  classNames: string;
  text: string;
};

export type OpClass =
  | 'PASS'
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

export function classifyKit(switchOk: boolean, matches: boolean): OpClass {
  return switchOk && matches ? 'PASS' : 'FAIL-UNREACHABLE';
}

export function classifyPage(
  kind: OpKind,
  pointerChanged: boolean,
  switchChanged: boolean,
  extraKeysChanged: boolean,
): OpClass {
  if (extraKeysChanged && !switchChanged) return 'FAIL-EXTRA-KEYS';
  if (pointerChanged && !switchChanged) {
    if (kind === 'drag') return 'FAIL-DRAG-ONLY';
    if (kind === 'hover') return 'FAIL-HOVER-ONLY';
    return 'FAIL-POINTER-ONLY';
  }
  return 'PASS';
}
