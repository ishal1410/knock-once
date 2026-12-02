export type Options = { target: string; dwellMs: number | null; ghost: boolean; scanBudget: number };

const DEFAULT_SCAN_BUDGET = 30;

function parseNumber(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d+(\.\d+)?$/.test(raw)) return null;
  return Number(raw);
}

/** Parses `<target> [--dwell N] [--ghost] [--scan-budget N]`. Pure: never throws. */
export function parseArgs(argv: string[]): Options | { error: string } {
  let target: string | null = null;
  let dwellMs: number | null = null;
  let ghost = false;
  let scanBudget = DEFAULT_SCAN_BUDGET;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--ghost') {
      ghost = true;
    } else if (arg === '--dwell' || arg === '--scan-budget') {
      const raw = argv[i + 1];
      const n = parseNumber(raw);
      if (n === null) {
        return { error: `${arg} requires a numeric value${raw === undefined ? '' : `, got "${raw}"`}` };
      }
      i++;
      if (arg === '--dwell') dwellMs = n;
      else scanBudget = n;
    } else if (arg.startsWith('--')) {
      return { error: `unknown option ${arg}` };
    } else if (target === null) {
      target = arg;
    } else {
      return { error: `unexpected argument "${arg}"` };
    }
  }

  if (target === null) return { error: 'missing target: usage haunt-check <target> [--dwell N] [--ghost] [--scan-budget N]' };
  return { target, dwellMs, ghost, scanBudget };
}
