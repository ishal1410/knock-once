import { describe, expect, it } from 'vitest';
import { parseArgs } from './args.ts';

describe('parseArgs', () => {
  it('parses a bare target with defaults', () => {
    expect(parseArgs(['apps/jack'])).toEqual({
      target: 'apps/jack',
      dwellMs: null,
      ghost: false,
      scanBudget: 30,
      budgetMs: 150000,
    });
  });

  it('parses --budget-ms and rejects a non-numeric value', () => {
    expect(parseArgs(['t', '--budget-ms', '5000'])).toHaveProperty('budgetMs', 5000);
    expect(parseArgs(['t', '--budget-ms', 'x'])).toHaveProperty('error');
  });

  it('parses all options in any order', () => {
    expect(parseArgs(['--ghost', 'a.html', '--dwell', '60', '--scan-budget', '12'])).toEqual({
      target: 'a.html',
      dwellMs: 60,
      ghost: true,
      scanBudget: 12,
      budgetMs: 150000,
    });
  });

  it('errors on missing target', () => {
    expect(parseArgs([])).toHaveProperty('error');
    expect(parseArgs(['--ghost'])).toHaveProperty('error');
  });

  it('errors on missing or non-numeric --dwell', () => {
    expect(parseArgs(['t', '--dwell'])).toHaveProperty('error');
    expect(parseArgs(['t', '--dwell', 'abc'])).toHaveProperty('error');
    expect(parseArgs(['t', '--dwell', '--ghost'])).toHaveProperty('error');
  });

  it('errors on missing or non-numeric --scan-budget', () => {
    expect(parseArgs(['t', '--scan-budget'])).toHaveProperty('error');
    expect(parseArgs(['t', '--scan-budget', 'x1'])).toHaveProperty('error');
  });

  it('errors on unknown options and extra positionals', () => {
    expect(parseArgs(['t', '--nope'])).toHaveProperty('error');
    expect(parseArgs(['t', 'u'])).toHaveProperty('error');
  });
});
