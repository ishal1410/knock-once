// DOM wiring for RAPPING TABLE. State lives in a closure; render projects it to the DOM.
import { mountScanner } from '../../kit/registry.ts';
import type { ScanAction, ScanRow, Scanner } from '../../kit/registry.ts';
import { appendChar, clearSentence, deleteChar } from './sentence.ts';
import { speak } from './speech.ts';
import type { SpeechServiceLike } from './speech.ts';
import {
  CONTROLS,
  CONTROLS_ROW_ID,
  LETTER_ROWS,
  PHRASES,
  PHRASES_ROW_ID,
} from './layout.ts';

export const PLACEHOLDER_TEXT = 'Knock to start typing';
export const NAV_ROW_ID = 'nav';
export const SENTENCE_KEY = 'knock.sentence';
/** Only text the letter keys can produce is restored from storage. */
const RESTORABLE = /^[a-z ]*$/;

export type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

/** Current `location.search`, or '' when there is no location. */
function currentSearch(): string {
  try {
    return String((globalThis as { location?: { search?: unknown } }).location?.search ?? '');
  } catch {
    return '';
  }
}

export type RappingTableDeps = {
  document: Document;
  speechService: SpeechServiceLike | undefined;
  utteranceCtor: (new (text: string) => unknown) | undefined;
  /** Called with the Home link; main.ts passes location.assign. Defaults to doing nothing. */
  navigate?: (href: string) => void;
  /** Keeps the sentence across a visit to Home; main.ts passes sessionStorage. */
  storage?: StorageLike;
  /** Optional overrides; default to elements with id text-bar / spoken-banner / rows. */
  textBar?: HTMLElement;
  banner?: HTMLElement;
  rowsContainer?: HTMLElement;
};

export type RappingTable = {
  scanner: Scanner;
  rows: ScanRow[];
  textBar: HTMLElement;
  banner: HTMLElement;
  rowsContainer: HTMLElement;
};

function byId(doc: Document, id: string): HTMLElement {
  const el = doc.querySelector(`[id="${id}"]`) as HTMLElement | null;
  if (!el) throw new Error(`rapping-table: missing element #${id}`);
  return el;
}

export function mountRappingTable(deps: RappingTableDeps): RappingTable {
  const doc = deps.document;
  const textBar = deps.textBar ?? byId(doc, 'text-bar');
  const banner = deps.banner ?? byId(doc, 'spoken-banner');
  const rowsContainer = deps.rowsContainer ?? byId(doc, 'rows');

  function restoreSentence(): string {
    try {
      const saved = deps.storage?.getItem(SENTENCE_KEY);
      return typeof saved === 'string' && RESTORABLE.test(saved) ? saved : '';
    } catch {
      return '';
    }
  }

  function persistSentence(): void {
    try {
      deps.storage?.setItem(SENTENCE_KEY, state.sentence);
    } catch {
      // Storage can be blocked; the sentence then lasts for this page only.
    }
  }

  let state: { sentence: string } = { sentence: restoreSentence() };
  let bannerText = '';

  function render(): void {
    persistSentence();
    const empty = state.sentence === '';
    textBar.textContent = empty ? PLACEHOLDER_TEXT : state.sentence;
    textBar.setAttribute('data-empty', empty ? 'true' : 'false');
    const shown = bannerText !== '';
    banner.textContent = bannerText;
    banner.hidden = !shown;
    if (shown) banner.removeAttribute('hidden');
    else banner.setAttribute('hidden', '');
    banner.setAttribute('data-spoken', shown ? 'true' : 'false');
  }

  function say(text: string): void {
    const result = speak(deps.speechService, deps.utteranceCtor, text);
    bannerText = result.spoken ? '' : result.bannerText;
    render();
  }

  function makeAction(
    id: string,
    label: string,
    run: () => void,
    parent: HTMLElement,
  ): ScanAction {
    const element = doc.createElement('div');
    element.textContent = label;
    parent.appendChild(element);
    return { id, label, element, run };
  }

  function makeRow(id: string): { id: string; element: HTMLElement; items: ScanAction[] } {
    const element = doc.createElement('div');
    rowsContainer.appendChild(element);
    return { id, element, items: [] };
  }

  const rows: ScanRow[] = [];

  const phrases = makeRow(PHRASES_ROW_ID);
  for (const p of PHRASES) {
    phrases.items.push(makeAction(p.id, p.label, () => say(p.text), phrases.element));
  }
  rows.push(phrases);

  const controls = makeRow(CONTROLS_ROW_ID);
  const controlRuns: Record<string, () => void> = {
    speak: () => {
      if (state.sentence.trim() === '') return;
      say(state.sentence);
    },
    delete: () => {
      state = { sentence: deleteChar(state.sentence) };
      render();
    },
    clear: () => {
      state = { sentence: clearSentence(state.sentence) };
      render();
    },
  };
  for (const c of CONTROLS) {
    controls.items.push(makeAction(c.id, c.label, controlRuns[c.id], controls.element));
  }
  rows.push(controls);

  for (const def of LETTER_ROWS) {
    const row = makeRow(def.id);
    for (const l of def.letters) {
      row.items.push(
        makeAction(
          l.id,
          l.label,
          () => {
            state = { sentence: appendChar(state.sentence, l.char) };
            render();
          },
          row.element,
        ),
      );
    }
    rows.push(row);
  }

  // Last row: back to Home, keeping ?dwell and the sentence.
  const nav = makeRow(NAV_ROW_ID);
  nav.items.push(
    makeAction('go-home', 'Home', () => deps.navigate?.('../../' + currentSearch()), nav.element),
  );
  rows.push(nav);

  render();

  const scanner = mountScanner({
    mode: 'row-column',
    rows,
    screen: 'rapping-table',
    snapshot: () => ({ sentence: state.sentence }),
  });

  return { scanner, rows, textBar, banner, rowsContainer };
}
