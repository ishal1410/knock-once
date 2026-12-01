// Pure sentence transitions. No DOM or speech access.

export type Sentence = string;

/** Append exactly one character (a-z or ' ') to the sentence. */
export function appendChar(sentence: Sentence, char: string): Sentence {
  return sentence + char;
}

/** Remove the last character; the empty sentence is returned unchanged. */
export function deleteChar(sentence: Sentence): Sentence {
  return sentence.length === 0 ? '' : sentence.slice(0, -1);
}

/** Always returns the empty sentence. */
export function clearSentence(_sentence: Sentence): Sentence {
  return '';
}
