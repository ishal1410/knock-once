import { describe, expect, it } from 'vitest';
import { explorePage } from './page-explore.ts';
import type { Outcome, StateView } from './page-explore.ts';
import type { OpClass } from './classify.ts';

type Op = { id: string };
const op = (id: string): Op => ({ id });
const ids = (prefix: Op[]): string => prefix.map((o) => o.id).join('>');

/** Model of the costume picker: Save is disabled until a costume is chosen. */
function picker() {
  const key = (prefix: Op[]) => (prefix.some((o) => o.id === 'choose') ? 'chosen' : 'fresh') +
    (prefix.some((o) => o.id === 'save') ? '+saved' : '');
  return {
    async view(prefix: Op[]): Promise<StateView<Op>> {
      return { key: key(prefix), ops: [op('choose'), op('save')] };
    },
    async test(prefix: Op[], o: Op): Promise<Outcome<string>> {
      const chosen = prefix.some((p) => p.id === 'choose');
      if (o.id === 'save' && !chosen) return { live: false };
      const next = key([...prefix, o]);
      return { live: true, cls: next === key(prefix) ? 'INCONCLUSIVE' : 'PASS', nextKey: next, detail: ids(prefix) };
    },
  };
}

describe('explorePage', () => {
  it('tests a disabled-at-start operation in the state where it is live', async () => {
    const r = await explorePage(picker());
    const save = r.results.find((x) => x.op.id === 'save')!;
    expect(save.cls).toBe('PASS');
    expect(save.prefix.map((o) => o.id)).toEqual(['choose']);
  });

  it('an operation never live is INCONCLUSIVE "disabled in all explored states"', async () => {
    const r = await explorePage<Op, string>({
      async view() {
        return { key: 'only', ops: [op('dead')] };
      },
      async test() {
        return { live: false };
      },
    });
    expect(r.results).toHaveLength(1);
    expect(r.results[0].cls).toBe('INCONCLUSIVE');
    expect(r.results[0].reason).toBe('disabled in all explored states');
  });

  it('one operation throwing never crashes the run', async () => {
    const r = await explorePage<Op, string>({
      async view() {
        return { key: 's', ops: [op('boom'), op('fine')] };
      },
      async test(_p, o) {
        if (o.id === 'boom') throw new Error('Timeout 30000ms exceeded');
        return { live: true, cls: 'PASS', nextKey: 's', detail: '' };
      },
    });
    const boom = r.results.find((x) => x.op.id === 'boom')!;
    expect(boom.cls).toBe('INCONCLUSIVE');
    expect(boom.reason).toContain('Timeout');
    expect(r.results.find((x) => x.op.id === 'fine')!.cls).toBe('PASS');
  });

  it('a failing view of a non-start state is skipped', async () => {
    const r = await explorePage<Op, string>({
      async view(prefix) {
        if (prefix.length > 0) throw new Error('replay failed');
        return { key: 'root', ops: [op('a')] };
      },
      async test() {
        return { live: true, cls: 'PASS', nextKey: 'next', detail: '' };
      },
    });
    expect(r.results.map((x) => x.cls)).toEqual(['PASS']);
  });

  it('explores states at most two PASS operations deep', async () => {
    // Op n+1 appears only after op n; op c needs a prefix of length 2, op d of length 3.
    const chain = ['a', 'b', 'c', 'd'];
    const seenPrefixLengths: number[] = [];
    const r = await explorePage<Op, string>({
      async view(prefix) {
        seenPrefixLengths.push(prefix.length);
        return { key: ids(prefix), ops: [op(chain[prefix.length])] };
      },
      async test(prefix, o) {
        return { live: true, cls: 'PASS', nextKey: ids([...prefix, o]), detail: '' };
      },
    });
    expect(Math.max(...seenPrefixLengths)).toBe(2);
    expect(r.results.map((x) => x.op.id)).toEqual(['a', 'b', 'c']);
    expect(r.truncated).toBe(false);
  });

  it('stops at 50 states and says so', async () => {
    const many = Array.from({ length: 80 }, (_, i) => op(`o${i}`));
    const views: string[] = [];
    const r = await explorePage<Op, string>({
      async view(prefix) {
        views.push(ids(prefix));
        return { key: ids(prefix), ops: many };
      },
      async test(prefix, o) {
        return { live: true, cls: 'PASS', nextKey: ids([...prefix, o]), detail: '' };
      },
    });
    expect(views.length).toBe(50);
    expect(r.states).toBe(50);
    expect(r.truncated).toBe(true);
  });

  it('a failure in any explored state wins over a pass elsewhere', async () => {
    const r = await explorePage<Op, string>({
      async view(prefix) {
        return { key: ids(prefix), ops: [op('go'), op('canvas')] };
      },
      async test(prefix, o) {
        if (o.id === 'go') return { live: true, cls: 'PASS', nextKey: ids([...prefix, o]), detail: '' };
        const cls: OpClass = prefix.length === 0 ? 'PASS' : 'FAIL-POINTER-ONLY';
        return { live: true, cls, nextKey: null, detail: ids(prefix) };
      },
    });
    const c = r.results.find((x) => x.op.id === 'canvas')!;
    expect(c.cls).toBe('FAIL-POINTER-ONLY');
    expect(c.prefix.length).toBeGreaterThan(0);
  });

  it('does not retest an operation that already failed in an earlier state', async () => {
    const calls: string[] = [];
    const r = await explorePage<Op, string>({
      async view(prefix) {
        return { key: ids(prefix), ops: [op('go'), op('bad'), op('fine')] };
      },
      async test(prefix, o) {
        calls.push(`${ids(prefix)}|${o.id}`);
        if (o.id === 'bad') return { live: true, cls: 'FAIL-POINTER-ONLY', nextKey: null, detail: '' };
        return { live: true, cls: 'PASS', nextKey: o.id === 'go' ? ids([...prefix, o]) : null, detail: '' };
      },
    });
    expect(calls.filter((c) => c.endsWith('|bad'))).toEqual(['|bad']);
    expect(calls.filter((c) => c.endsWith('|fine')).length).toBeGreaterThan(1);
    expect(r.results.find((x) => x.op.id === 'bad')!.cls).toBe('FAIL-POINTER-ONLY');
  });

  it('stops when shouldStop turns true and marks untested operations', async () => {
    let tests = 0;
    const r = await explorePage<Op, string>({
      async view(prefix) {
        return { key: ids(prefix), ops: [op('a'), op('b'), op('c')] };
      },
      async test(prefix, o) {
        tests++;
        return { live: true, cls: 'PASS', nextKey: ids([...prefix, o]), detail: '' };
      },
      shouldStop: () => tests >= 2,
    });
    expect(tests).toBe(2);
    expect(r.stopped).toBe(true);
    expect(r.truncated).toBe(true);
    const c = r.results.find((x) => x.op.id === 'c')!;
    expect(c.cls).toBe('INCONCLUSIVE');
    expect(c.reason).toBe('not tested: time budget ran out');
  });

  it('shouldStop true from the start still returns a result for the start state operations', async () => {
    const r = await explorePage<Op, string>({
      async view() {
        return { key: 'root', ops: [op('a')] };
      },
      async test() {
        return { live: true, cls: 'PASS', nextKey: null, detail: '' };
      },
      shouldStop: () => true,
    });
    expect(r.stopped).toBe(true);
    expect(r.results.map((x) => x.reason)).toEqual(['not tested: time budget ran out']);
  });

  it('reports progress as state number, operation index and total', async () => {
    const seen: string[] = [];
    await explorePage<Op, string>({
      async view(prefix) {
        return { key: ids(prefix), ops: [op('a'), op('b')] };
      },
      async test(prefix, o) {
        return { live: true, cls: 'PASS', nextKey: o.id === 'a' && prefix.length === 0 ? 'x' : null, detail: '' };
      },
      onProgress: (p) => seen.push(`${p.state}:${p.index}/${p.total}`),
    });
    expect(seen).toEqual(['1:1/2', '1:2/2', '2:1/2', '2:2/2']);
  });

  it('runs tests concurrently up to the limit and keeps results in operation order', async () => {
    let running = 0;
    let peak = 0;
    const r = await explorePage<Op, string>({
      async view() {
        return { key: 's', ops: ['a', 'b', 'c', 'd', 'e'].map(op) };
      },
      async test(_p, o) {
        running++;
        peak = Math.max(peak, running);
        await new Promise((res) => setTimeout(res, o.id === 'a' ? 20 : 1));
        running--;
        return { live: true, cls: 'PASS', nextKey: null, detail: '' };
      },
      concurrency: 3,
    });
    expect(peak).toBe(3);
    expect(r.results.map((x) => x.op.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('tests operations without a result yet before retesting ones that already passed', async () => {
    const calls: string[] = [];
    await explorePage<Op, string>({
      async view(prefix) {
        return { key: ids(prefix), ops: prefix.length === 0 ? [op('go'), op('old')] : [op('old'), op('go'), op('fresh')] };
      },
      async test(prefix, o) {
        calls.push(`${ids(prefix)}|${o.id}`);
        return { live: true, cls: 'PASS', nextKey: o.id === 'go' && prefix.length === 0 ? 'x' : null, detail: '' };
      },
      maxDepth: 1,
    });
    expect(calls.slice(2)).toEqual(['go|fresh', 'go|old', 'go|go']);
  });

  it('does not re-explore a state reached twice', async () => {
    const views: string[] = [];
    await explorePage<Op, string>({
      async view(prefix) {
        views.push(ids(prefix));
        return { key: prefix.length === 0 ? 'root' : 'same', ops: [op('x'), op('y')] };
      },
      async test(prefix) {
        return { live: true, cls: 'PASS', nextKey: prefix.length === 0 ? 'same' : 'same', detail: '' };
      },
    });
    expect(views).toEqual(['', 'x']);
  });
});
