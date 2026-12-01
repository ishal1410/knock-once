import { mountRappingTable } from './app.ts';

const speechService = 'speechSynthesis' in window ? window.speechSynthesis : undefined;
const utteranceCtor =
  typeof window.SpeechSynthesisUtterance === 'function' ? window.SpeechSynthesisUtterance : undefined;

mountRappingTable({ document, speechService, utteranceCtor });
