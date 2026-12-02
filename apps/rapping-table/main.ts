import { mountRappingTable } from './app.ts';

const speechService = 'speechSynthesis' in window ? window.speechSynthesis : undefined;
const utteranceCtor =
  typeof window.SpeechSynthesisUtterance === 'function' ? window.SpeechSynthesisUtterance : undefined;

let storage: Storage | undefined;
try {
  storage = window.sessionStorage;
} catch {
  storage = undefined;
}

mountRappingTable({
  document,
  speechService,
  utteranceCtor,
  navigate: (href) => window.location.assign(href),
  storage,
});
