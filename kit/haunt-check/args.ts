export type Options = {
  target: string;
  dwellMs: number | null;
  ghost: boolean;
  scanBudget: number;
  /** Page-mode run time budget in ms. */
  budgetMs: number;
};

const DEFAULT_SCAN_BUDGET = 30;
export const DEFAULT_BUDGET_MS = 150_000;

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
  let budgetMs = DEFAULT_BUDGET_MS;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--ghost') {
      ghost = true;
    } else if (arg === '--dwell' || arg === '--scan-budget' || arg === '--budget-ms') {
      const raw = argv[i + 1];
      const n = parseNumber(raw);
      if (n === null) {
        return { error: `${arg} requires a numeric value${raw === undefined ? '' : `, got "${raw}"`}` };
      }
      i++;
      if (arg === '--dwell') dwellMs = n;
      else if (arg === '--budget-ms') budgetMs = n;
      else scanBudget = n;
    } else if (arg.startsWith('--')) {
      return { error: `unknown option ${arg}` };
    } else if (target === null) {
      target = arg;
    } else {
      return { error: `unexpected argument "${arg}"` };
    }
  }

  if (target === null) return { error: 'missing target: usage haunt-check <target> [--dwell N] [--ghost] [--scan-budget N] [--budget-ms N]' };
  return { target, dwellMs, ghost, scanBudget, budgetMs };
}
