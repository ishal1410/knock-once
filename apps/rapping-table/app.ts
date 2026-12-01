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

export type RappingTableDeps = {
  document: Document;
  speechService: SpeechServiceLike | undefined;
  utteranceCtor: (new (text: string) => unknown) | undefined;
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

  let state: { sentence: string } = { sentence: '' };
  let bannerText = '';

  function render(): void {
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

  render();

  const scanner = mountScanner({
    mode: 'row-column',
    rows,
    screen: 'rapping-table',
    snapshot: () => ({ sentence: state.sentence }),
  });

  return { scanner, rows, textBar, banner, rowsContainer };
}
