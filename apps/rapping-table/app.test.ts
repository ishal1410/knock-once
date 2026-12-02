import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { mountRappingTable, PLACEHOLDER_TEXT } from './app.ts';
import { appendChar, deleteChar, clearSentence } from './sentence.ts';
import type { RappingTable } from './app.ts';
import { installFakeDom } from '../../kit/test/fake-dom.ts';
import type { FakeDom } from '../../kit/test/fake-dom.ts';

let dom: FakeDom;
let mounted: RappingTable | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  dom = installFakeDom();
});

afterEach(() => {
  mounted?.scanner.destroy();
  mounted = undefined;
  dom.uninstall();
  vi.useRealTimers();
});

/** A fake speech service with one voice, plus an utterance constructor that records its text. */
export function makeSpeechFakes(voices: unknown[] = [{ name: 'fake' }]) {
  const spoken: string[] = [];
  class FakeUtterance {
    text: string;
    constructor(text: string) {
      this.text = text;
      spoken.push(text);
    }
  }
  const service = {
    getVoices: vi.fn(() => voices),
    speak: vi.fn((_u: unknown) => {}),
    cancel: vi.fn(),
  };
  return { service, utteranceCtor: FakeUtterance, spoken };
}

export type SetupOverrides = {
  speechService?: any;
  utteranceCtor?: (new (text: string) => unknown) | undefined;
  navigate?: (href: string) => void;
  storage?: { getItem(k: string): string | null; setItem(k: string, v: string): void };
};

/** Create the three page elements in the fake DOM and mount the app. Reusable by property tests. */
export function setup(overrides: SetupOverrides = {}) {
  const fakes = makeSpeechFakes();
  const textBar = dom.document.createElement('div');
  textBar.setAttribute('id', 'text-bar');
  const banner = dom.document.createElement('div');
  banner.setAttribute('id', 'spoken-banner');
  const rowsContainer = dom.document.createElement('div');
  rowsContainer.setAttribute('id', 'rows');
  dom.body.appendChild(textBar);
  dom.body.appendChild(banner);
  dom.body.appendChild(rowsContainer);

  const speechService = 'speechService' in overrides ? overrides.speechService : fakes.service;
  const utteranceCtor = 'utteranceCtor' in overrides ? overrides.utteranceCtor : fakes.utteranceCtor;
  mounted = mountRappingTable({
    document: dom.document,
    speechService,
    utteranceCtor,
    navigate: overrides.navigate,
    storage: overrides.storage,
  });
  const knock = (): any => (dom.window as any).__knock;
  return { app: mounted, knock, fakes, textBar, banner, rowsContainer };
}

const PHRASES: [string, string][] = [
  ['phrase-yes', 'Yes'],
  ['phrase-no', 'No'],
  ['phrase-pain', 'I am in pain'],
  ['phrase-thirsty', "I'm thirsty"],
  ['phrase-call', 'Please call someone'],
];

describe('rapping-table structure and API', () => {
  it('registers rows in order with the expected ids', () => {
    const { app } = setup();
    expect(app.rows.map((r) => r.id)).toEqual([
      'phrases',
      'controls',
      'letters-1',
      'letters-2',
      'letters-3',
      'letters-4',
      'letters-5',
      'nav',
    ]);
    // Row elements carry data-scan-group.
    for (const r of app.rows) expect(r.element.getAttribute('data-scan-group')).toBe(r.id);
  });

  it('registers fixed phrase and control ids, labels and order', () => {
    const { app } = setup();
    const [phrases, controls] = app.rows;
    expect(phrases.items.map((i) => [i.id, i.label])).toEqual(
      PHRASES.map(([id, text]) => [id, text]),
    );
    expect(controls.items.map((i) => i.id)).toEqual(['speak', 'delete', 'clear']);
  });

  it('lays out letters a-z then space in rows of at most 6', () => {
    const { app } = setup();
    const letterRows = app.rows.slice(2, 7);
    expect(letterRows.map((r) => r.items.length)).toEqual([6, 6, 6, 6, 3]);
    const ids = letterRows.flatMap((r) => r.items.map((i) => i.id));
    expect(ids).toEqual([
      ...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => `letter-${c}`),
      'letter-space',
    ]);
    const space = letterRows[4].items[2];
    expect(space.label).toBe('Space');
  });

  it('exposes 36 unique action ids with non-empty labels', () => {
    const { knock } = setup();
    const actions: { id: string; label: string }[] = knock().actions();
    expect(actions).toHaveLength(36);
    expect(new Set(actions.map((a) => a.id)).size).toBe(36);
    for (const a of actions) expect(a.label.length).toBeGreaterThan(0);
  });

  it('the last row is nav with one item go-home labelled Home', () => {
    const { app } = setup();
    const nav = app.rows.at(-1)!;
    expect(nav.id).toBe('nav');
    expect(nav.items.map((i) => [i.id, i.label])).toEqual([['go-home', 'Home']]);
    expect(nav.items[0].element.textContent).toBe('Home');
  });
});

describe('rapping-table Home item and sentence persistence', () => {
  function makeStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
      data,
      getItem: vi.fn((k: string) => data.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => void data.set(k, v)),
    };
  }

  it('go-home calls the injected navigate with ../../ plus the current search, and keeps the sentence', () => {
    dom.setSearch('?dwell=1500');
    const navigate = vi.fn();
    const { knock } = setup({ navigate });
    knock().run('letter-h');
    knock().run('go-home');
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith('../../?dwell=1500');
    expect(knock().snapshot()).toEqual({ sentence: 'h' });
  });

  it('go-home with no search goes to ../../', () => {
    const navigate = vi.fn();
    const { knock } = setup({ navigate });
    knock().run('go-home');
    expect(navigate).toHaveBeenCalledWith('../../');
  });

  it('the sentence survives a remount through sessionStorage knock.sentence', () => {
    const storage = makeStorage();
    const first = setup({ storage });
    first.knock().run('letter-h');
    first.knock().run('letter-i');
    expect(storage.data.get('knock.sentence')).toBe('hi');
    mounted!.scanner.destroy();
    mounted = undefined;
    dom.uninstall();
    dom = installFakeDom();

    const second = setup({ storage });
    expect(second.knock().snapshot()).toEqual({ sentence: 'hi' });
    expect(second.textBar.textContent).toBe('hi');
    expect(second.textBar.getAttribute('data-empty')).toBe('false');
    second.knock().run('clear');
    expect(storage.data.get('knock.sentence')).toBe('');
  });

  it('ignores a stored value the keyboard could not have typed', () => {
    const storage = makeStorage({ 'knock.sentence': '<b>hi</b>' });
    const { knock } = setup({ storage });
    expect(knock().snapshot()).toEqual({ sentence: '' });
  });

  it('works when storage is absent or throws', () => {
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const { knock } = setup({ storage: throwing });
    expect(knock().snapshot()).toEqual({ sentence: '' });
    expect(() => knock().run('letter-a')).not.toThrow();
    expect(knock().snapshot()).toEqual({ sentence: 'a' });
  });
});

describe('rapping-table structure and API (continued)', () => {

  it('mounts with screen rapping-table', () => {
    const { knock } = setup();
    expect(knock().screen).toBe('rapping-table');
  });

  it('mounts in row-column mode: first highlight is the phrases row, a press enters it', () => {
    const { app, knock } = setup();
    const active = () => dom.queryAll('[data-scan-active="true"]');
    expect(active()).toEqual([app.rows[0].element]);
    dom.pressKey(' ');
    expect(active()).toEqual([app.rows[0].items[0].element]);
    expect(knock().active).toBe('phrase-yes');
  });

  it.each(PHRASES)('run(%s) speaks exactly %j', (id, text) => {
    const { knock, fakes, textBar } = setup();
    knock().run(id);
    expect(fakes.spoken).toEqual([text]);
    expect(fakes.service.speak).toHaveBeenCalledTimes(1);
    expect(fakes.service.cancel).not.toHaveBeenCalled();
    expect(knock().snapshot()).toEqual({ sentence: '' });
    expect(textBar.getAttribute('data-empty')).toBe('true');
  });

  it('run(id) for a phrase matches the effect of selecting it with presses', () => {
    const viaRun = setup();
    viaRun.knock().run('phrase-yes');
    const runSpoken = [...viaRun.fakes.spoken];
    const runSnapshot = viaRun.knock().snapshot();
    mounted?.scanner.destroy();
    mounted = undefined;

    const viaPress = setup();
    dom.pressKey(' '); // enter phrases row
    vi.advanceTimersByTime(400); // clear the refractory window
    dom.pressKey(' '); // select phrase-yes
    expect(viaPress.fakes.spoken).toEqual(runSpoken);
    expect(viaPress.fakes.service.speak).toHaveBeenCalledTimes(1);
    expect(viaPress.knock().snapshot()).toEqual(runSnapshot);
  });

  it("run('nope') throws the registry unknown-action error", () => {
    const { knock } = setup();
    expect(() => knock().run('nope')).toThrow(/unknown action id: nope/);
  });

  it('snapshot() has exactly the key sentence and tracks letters', () => {
    const { knock } = setup();
    expect(Object.keys(knock().snapshot())).toEqual(['sentence']);
    expect(knock().snapshot()).toEqual({ sentence: '' });
    knock().run('letter-h');
    knock().run('letter-space');
    knock().run('letter-i');
    expect(knock().snapshot()).toEqual({ sentence: 'h i' });
    expect(Object.keys(knock().snapshot())).toEqual(['sentence']);
  });
});

// Feature: rapping-table, Property 6
describe('Property 6: render, snapshot, and state agree after any sequence of edits', () => {
  const LETTER_IDS = [...'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => `letter-${c}`), 'letter-space'];
  const opArb = fc.oneof(
    fc.constantFrom(...LETTER_IDS).map((id) => ({ id, kind: 'append' as const })),
    fc.constant({ id: 'delete', kind: 'delete' as const }),
    fc.constant({ id: 'clear', kind: 'clear' as const }),
  );

  /**
   * **Validates: Requirements 4.3, 4.5, 4.6, 4.7, 9.5**
   */
  it('Text_Bar text, snapshot().sentence, and the expected trace are equal after every edit', () => {
    // One mount for the whole property; each run starts from a cleared (empty) sentence.
    const { knock, textBar } = setup();
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        knock().run('clear');
        let expected = '';
        const check = () => {
          const empty = expected === '';
          expect(knock().snapshot().sentence).toBe(expected);
          expect(textBar.textContent).toBe(empty ? PLACEHOLDER_TEXT : expected);
          expect(textBar.getAttribute('data-empty')).toBe(empty ? 'true' : 'false');
        };
        check();
        for (const op of ops) {
          knock().run(op.id);
          if (op.kind === 'append') {
            expected = appendChar(expected, op.id === 'letter-space' ? ' ' : op.id.slice('letter-'.length));
          } else if (op.kind === 'delete') {
            expected = deleteChar(expected);
          } else {
            expected = clearSentence(expected);
          }
          check();
        }
      }),
      { numRuns: 100 },
    );
  });
});

const charId = (c: string) => (c === ' ' ? 'letter-space' : `letter-${c}`);
/** Random sentence built from runs of letters and spaces, as the app can produce it. */
const sentenceArb = fc
  .array(
    fc.oneof(
      fc
        .array(fc.constantFrom(...'abcdefghijklmnopqrstuvwxyz'.split('')), { minLength: 1, maxLength: 6 })
        .map((a) => a.join('')),
      fc.array(fc.constant(' '), { minLength: 1, maxLength: 3 }).map((a) => a.join('')),
    ),
    { maxLength: 8 },
  )
  .map((runs) => runs.join(''));

/** Reset to an empty sentence and clear all recorded speech calls. */
function resetRun(ctx: ReturnType<typeof setup>) {
  ctx.knock().run('clear');
  ctx.fakes.service.getVoices.mockClear();
  ctx.fakes.service.speak.mockClear();
  ctx.fakes.service.cancel.mockClear();
  ctx.fakes.spoken.length = 0;
}

function typeSentence(ctx: ReturnType<typeof setup>, s: string) {
  for (const c of s) ctx.knock().run(charId(c));
}

// Feature: rapping-table, Property 7
describe('Property 7: speak is invoked with exact text, and only when speakable', () => {
  /**
   * **Validates: Requirements 3.2, 5.1, 5.2, 5.3**
   */
  it('speak control speaks the exact sentence once when it has a non-space char, else not at all', () => {
    const ctx = setup();
    fc.assert(
      fc.property(sentenceArb, (s) => {
        resetRun(ctx);
        typeSentence(ctx, s);
        ctx.knock().run('speak');
        if (s.trim() !== '') {
          expect(ctx.fakes.service.speak).toHaveBeenCalledTimes(1);
          const utterance = ctx.fakes.service.speak.mock.calls[0][0] as { text: string };
          expect(utterance.text).toBe(s);
          expect(ctx.fakes.spoken).toEqual([s]);
        } else {
          expect(ctx.fakes.service.speak).not.toHaveBeenCalled();
          expect(ctx.fakes.spoken).toEqual([]);
        }
        expect(ctx.knock().snapshot().sentence).toBe(s);
      }),
      { numRuns: 100 },
    );
  });
});

// Feature: rapping-table, Property 8
describe('Property 8: successful speech clears the banner and never cancels', () => {
  const speakOpArb = fc.oneof(
    fc.constantFrom(...PHRASES.map(([id]) => id)),
    fc.constant('speak'),
  );

  /**
   * **Validates: Requirements 7.3, 7.4**
   */
  it('after 2+ successful speak operations the banner is hidden and cancel is never called', () => {
    const ctx = setup();
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 10 }).map((t) => 'a' + t.replace(/[^a-z ]/g, 'b')),
        fc.array(speakOpArb, { minLength: 2, maxLength: 10 }),
        (s, ops) => {
          resetRun(ctx);
          typeSentence(ctx, s);
          for (const id of ops) {
            ctx.knock().run(id);
            expect(ctx.banner.getAttribute('data-spoken')).toBe('false');
            expect(ctx.banner.getAttribute('hidden')).toBe('');
            expect(ctx.banner.textContent).toBe('');
          }
          expect(ctx.fakes.service.speak).toHaveBeenCalledTimes(ops.length);
          expect(ctx.fakes.service.cancel).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 100 },
    );
  });
});

// Feature: rapping-table, Property 11
describe('Property 11: delete and clear never speak', () => {
  /**
   * **Validates: Requirements 6.4**
   */
  it('selecting delete or clear never invokes the speech service speak', () => {
    const ctx = setup();
    fc.assert(
      fc.property(sentenceArb, fc.array(fc.constantFrom('delete', 'clear'), { minLength: 1, maxLength: 6 }), (s, ops) => {
        resetRun(ctx);
        typeSentence(ctx, s);
        for (const id of ops) ctx.knock().run(id);
        expect(ctx.fakes.service.speak).not.toHaveBeenCalled();
        expect(ctx.fakes.spoken).toEqual([]);
      }),
      { numRuns: 100 },
    );
  });
});

// Feature: rapping-table, Property 12
describe('Property 12: phrase selection never changes the sentence', () => {
  /**
   * **Validates: Requirements 3.2**
   */
  it('every phrase leaves the sentence equal to what it was', () => {
    const ctx = setup();
    fc.assert(
      fc.property(sentenceArb, fc.constantFrom(...PHRASES.map(([id]) => id)), (s, id) => {
        resetRun(ctx);
        typeSentence(ctx, s);
        ctx.knock().run(id);
        expect(ctx.knock().snapshot().sentence).toBe(s);
      }),
      { numRuns: 100 },
    );
  });
});

const speakableArb = sentenceArb.filter((s) => s.trim() !== '');

type FailureMode = { name: string; overrides: () => SetupOverrides };
const FAILURE_MODES: FailureMode[] = [
  { name: 'undefined service', overrides: () => ({ speechService: undefined }) },
  { name: 'undefined utterance constructor', overrides: () => ({ utteranceCtor: undefined }) },
  {
    name: 'speak throws',
    overrides: () => {
      const f = makeSpeechFakes();
      f.service.speak.mockImplementation(() => {
        throw new Error('boom');
      });
      return { speechService: f.service, utteranceCtor: f.utteranceCtor };
    },
  },
];

// Feature: rapping-table, Property 9
describe('Property 9 (wiring): banner shows exactly the text under every failure mode', () => {
  for (const mode of FAILURE_MODES) {
    /**
     * **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.6**
     */
    it(`${mode.name}: speak control shows the sentence in the banner and never throws`, () => {
      const overrides = mode.overrides();
      const ctx = setup(overrides);
      const svc = overrides.speechService as { speak?: { mockClear(): void; mock: { calls: unknown[] } } } | undefined;
      fc.assert(
        fc.property(speakableArb, (s) => {
          resetRun(ctx);
          svc?.speak?.mockClear();
          ctx.banner.setAttribute('data-spoken', 'false');
          typeSentence(ctx, s);
          expect(() => ctx.knock().run('speak')).not.toThrow();
          expect(ctx.banner.textContent).toBe(s);
          expect(ctx.banner.getAttribute('data-spoken')).toBe('true');
          expect(ctx.banner.hasAttribute('hidden')).toBe(false);
        }),
        { numRuns: 100 },
      );
    });

    it(`${mode.name}: selecting a phrase shows its text in the banner and never throws`, () => {
      const overrides = mode.overrides();
      const ctx = setup(overrides);
      const svc = overrides.speechService as { speak?: { mockClear(): void; mock: { calls: unknown[] } } } | undefined;
      fc.assert(
        fc.property(fc.constantFrom(...PHRASES), ([id, text]) => {
          resetRun(ctx);
          svc?.speak?.mockClear();
          expect(() => ctx.knock().run(id)).not.toThrow();
          expect(ctx.banner.textContent).toBe(text);
          expect(ctx.banner.getAttribute('data-spoken')).toBe('true');
          expect(ctx.banner.hasAttribute('hidden')).toBe(false);
        }),
        { numRuns: 100 },
      );
    });
  }

  it('getVoices() returning [] still speaks and leaves the banner hidden', () => {
    const f = makeSpeechFakes([]);
    const ctx = setup({ speechService: f.service, utteranceCtor: f.utteranceCtor });
    typeSentence(ctx, 'hi');
    ctx.knock().run('speak');
    expect(f.service.speak).toHaveBeenCalledTimes(1);
    expect(ctx.banner.getAttribute('data-spoken')).toBe('false');
    expect(ctx.banner.textContent).toBe('');
  });
});

// Feature: rapping-table, Property 10
describe('Property 10: a later banner message replaces the earlier one', () => {
  /**
   * **Validates: Requirements 8.5**
   */
  it('after two fallback messages the banner text equals the second', () => {
    const ctx = setup({ speechService: undefined });
    fc.assert(
      fc.property(speakableArb, speakableArb, (first, second) => {
        resetRun(ctx);
        typeSentence(ctx, first);
        ctx.knock().run('speak');
        expect(ctx.banner.textContent).toBe(first);
        ctx.knock().run('clear');
        typeSentence(ctx, second);
        ctx.knock().run('speak');
        expect(ctx.banner.textContent).toBe(second);
        expect(ctx.banner.getAttribute('data-spoken')).toBe('true');
      }),
      { numRuns: 100 },
    );
  });
});
