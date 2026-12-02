// Pure report shape and builders. No DOM or browser imports.

export type OpClass =
  | 'PASS'
  | 'INCONCLUSIVE'
  | 'FAIL-UNREACHABLE'
  | 'FAIL-DRAG-ONLY'
  | 'FAIL-POINTER-ONLY'
  | 'FAIL-HOVER-ONLY'
  | 'FAIL-EXTRA-KEYS';

export type SwitchStep = { selector: string; key: string };

export type Trap = { selector: string; switchPath: SwitchStep[] };

export type OperationRecord = {
  id: string;
  class: OpClass;
  selector: string;
  switchPath: SwitchStep[];
  scanSteps: number;
  /** Why the class is INCONCLUSIVE, when known. */
  reason?: string;
};

export type Report = {
  target: string;
  mode: 'kit' | 'page';
  dwellMs: number;
  ok: boolean;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
};

export type ReportInput = {
  target: string;
  mode: 'kit' | 'page';
  dwellMs: number;
  operations: OperationRecord[];
  traps: Trap[];
};

export function buildReport(input: ReportInput): Report {
  // INCONCLUSIVE is listed but does not by itself make the report fail.
  const failed = input.operations.some((op) => op.class !== 'PASS' && op.class !== 'INCONCLUSIVE');
  let worst = 0;
  for (const op of input.operations) {
    if (op.scanSteps > worst) worst = op.scanSteps;
  }
  return {
    target: input.target,
    mode: input.mode,
    dwellMs: input.dwellMs,
    ok: !failed && input.traps.length === 0,
    worstScanSteps: worst,
    operations: input.operations,
    traps: input.traps,
  };
}

// reports/<name>.json, where name is the HTML file name without ".html" or
// the last segment of an app directory.
export function reportPath(target: string): string {
  const segments = target.split(/[\\/]+/).filter((s) => s.length > 0);
  const last = segments.length > 0 ? segments[segments.length - 1] : '';
  const name = last.toLowerCase().endsWith('.html') ? last.slice(0, -'.html'.length) : last;
  return `reports/${name}.json`;
}
