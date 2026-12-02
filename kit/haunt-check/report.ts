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
  /** Set when activating the operation navigated to another URL (an exit). */
  destination?: string;
};

export type Report = {
  target: string;
  mode: 'kit' | 'page';
  dwellMs: number;
  ok: boolean;
  worstScanSteps: number;
  operations: OperationRecord[];
  traps: Trap[];
  /** True when the state cap stopped the search before every reachable state was explored. */
  truncated: boolean;
  /** Why the search was truncated, when known (for example the time budget). */
  truncatedReason?: string;
};

export type ReportInput = {
  target: string;
  mode: 'kit' | 'page';
  dwellMs: number;
  operations: OperationRecord[];
  traps: Trap[];
  truncated: boolean;
  truncatedReason?: string;
};

/** The warning line to print when the search was truncated, else null. */
export function truncationWarning(report: Report): string | null {
  if (!report.truncated) return null;
  const why = report.truncatedReason ?? 'state cap reached';
  return `WARNING: ${why}, search truncated; some states and operations were not checked`;
}

export function buildReport(input: ReportInput): Report {
  // INCONCLUSIVE is listed but does not by itself make the report fail.
  const failed = input.operations.some((op) => op.class !== 'PASS' && op.class !== 'INCONCLUSIVE');
  let worst = 0;
  for (const op of input.operations) {
    if (op.scanSteps > worst) worst = op.scanSteps;
  }
  const report: Report = {
    target: input.target,
    mode: input.mode,
    dwellMs: input.dwellMs,
    ok: !failed && input.traps.length === 0,
    worstScanSteps: worst,
    operations: input.operations,
    traps: input.traps,
    truncated: input.truncated,
  };
  if (input.truncated && input.truncatedReason !== undefined) report.truncatedReason = input.truncatedReason;
  return report;
}

// reports/<name>.json, where name is the HTML file name without ".html" or
// the last segment of an app directory.
export function reportPath(target: string): string {
  const segments = target.split(/[\\/]+/).filter((s) => s.length > 0);
  const last = segments.length > 0 ? segments[segments.length - 1] : '';
  const name = last.toLowerCase().endsWith('.html') ? last.slice(0, -'.html'.length) : last;
  return `reports/${name}.json`;
}
