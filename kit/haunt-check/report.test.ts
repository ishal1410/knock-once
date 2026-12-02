import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { buildReport, reportPath, truncationWarning } from './report.ts';
import type { OpClass, OperationRecord, Report, SwitchStep, Trap } from './report.ts';

const classArb: fc.Arbitrary<OpClass> = fc.constantFrom<OpClass>(
  'PASS',
  'INCONCLUSIVE',
  'FAIL-UNREACHABLE',
  'FAIL-DRAG-ONLY',
  'FAIL-POINTER-ONLY',
  'FAIL-HOVER-ONLY',
  'FAIL-EXTRA-KEYS',
);
const stepArb: fc.Arbitrary<SwitchStep> = fc.record({
  selector: fc.string(),
  key: fc.constantFrom('Space', 'Enter', 'Tab'),
});
const opArb: fc.Arbitrary<OperationRecord> = fc.record({
  id: fc.string(),
  class: classArb,
  selector: fc.string(),
  switchPath: fc.array(stepArb, { maxLength: 5 }),
  scanSteps: fc.nat({ max: 1000 }),
});
const trapArb: fc.Arbitrary<Trap> = fc.record({
  selector: fc.string(),
  switchPath: fc.array(stepArb, { maxLength: 5 }),
});
const inputArb = fc.record({
  target: fc.string(),
  mode: fc.constantFrom<'kit' | 'page'>('kit', 'page'),
  dwellMs: fc.nat({ max: 5000 }),
  operations: fc.array(opArb, { maxLength: 8 }),
  traps: fc.array(trapArb, { maxLength: 4 }),
  truncated: fc.boolean(),
});

describe('report', () => {
  it('round-trips through JSON', () => {
    // Feature: haunt-check, Property 1: Report round trip
    // **Validates: Requirements 10.7**
    fc.assert(
      fc.property(inputArb, (input) => {
        const report: Report = buildReport(input);
        expect(JSON.parse(JSON.stringify(report))).toEqual(report);
      }),
      { numRuns: 100 },
    );
  });

  it('sets ok false iff an operation is not PASS or a trap exists', () => {
    // Feature: haunt-check, Property 2: Report ok reflects operations and traps
    // **Validates: Requirements 10.5, 10.6, 6.3, 9.3**
    fc.assert(
      fc.property(inputArb, (input) => {
        const report = buildReport(input);
        const expected =
          input.operations.every((o) => o.class === 'PASS' || o.class === 'INCONCLUSIVE') && input.traps.length === 0;
        expect(report.ok).toBe(expected);
        const max = input.operations.reduce((m, o) => Math.max(m, o.scanSteps), 0);
        expect(report.worstScanSteps).toBe(max);
      }),
      { numRuns: 100 },
    );
  });

  it('W3: records whether the state cap truncated the search, and warns only then', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const report = buildReport(input);
        expect(report.truncated).toBe(input.truncated);
        const w = truncationWarning(report);
        if (input.truncated) expect(w).toMatch(/^WARNING: /);
        else expect(w).toBeNull();
      }),
      { numRuns: 100 },
    );
  });

  it('derives the report path from a file name or the last directory segment', () => {
    // Feature: haunt-check, Property 4: Report path derivation
    // **Validates: Requirements 10.1**
    const nameArb = fc.stringMatching(/^[a-z0-9_-]{1,12}$/);
    const dirsArb = fc.array(nameArb, { maxLength: 3 });
    fc.assert(
      fc.property(dirsArb, nameArb, fc.constantFrom('/', '\\'), (dirs, name, sep) => {
        const file = [...dirs, `${name}.html`].join(sep);
        expect(reportPath(file)).toBe(`reports/${name}.json`);
        const dir = [...dirs, name].join(sep);
        expect(reportPath(dir)).toBe(`reports/${name}.json`);
        expect(reportPath(dir + sep)).toBe(`reports/${name}.json`);
      }),
      { numRuns: 100 },
    );
  });
});
